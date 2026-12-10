import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, Sequelize, Transaction } from "sequelize";
import { AnoSemestreService } from "../ano-semestre/ano-semestre.service";
import { usuarioAuditoriaAtual } from "../common/auditoria/contexto-auditoria";
import { CONVITE_ENCERRADO_DESISTENCIA } from "../common/desistencia";
import { agoraParede } from "../common/prazos-tcc";
import { lerHorariosRetirados, restaurarHorariosBanca } from "../common/horarios-banca";
import { AvisosTccService, SituacaoDefesa } from "../notificacoes/avisos-tcc.service";

interface TccDesistencia {
	id: number;
	ano: number;
	semestre: number;
	id_curso: number;
	fase: number;
	aprovado_projeto: boolean;
	aprovado_tcc: boolean;
	desistente_em: Date | null;
}

interface LinhaDefesa {
	membro_banca: string;
	fase: number;
	orientador: boolean;
	data_defesa: Date | null;
	avaliacao: number | string | null;
	local: string | null;
	horarios_retirados: unknown;
}

/** Defesa de uma fase removida pela desistência (para os avisos). */
export interface DefesaDesmarcada {
	fase: number;
	antes: SituacaoDefesa;
}

export interface ResultadoDesistencia {
	defesas_removidas: number[];
	defesas_mantidas: number[];
	horarios_restaurados: number;
	convites_encerrados: number;
}

/** "AAAA-MM-DDTHH:MM" da defesa (hora de parede gravada como UTC). */
const parede = (d: Date) => new Date(d).toISOString().slice(0, 16);

/**
 * Desistência do TCC. Ao marcar:
 * - defesas da fase sem nenhuma nota e ainda não realizadas são apagadas, e os horários de cada
 *   membro (o da defesa e os vizinhos de ±30 min, retirados no agendamento) voltam à disponibilidade;
 *   defesas com nota ou já passadas ficam como histórico;
 * - convites de banca não recusados da fase atual são encerrados (se a defesa da fase não ficou);
 * - os envolvidos são avisados e o lembrete de convite de banca do discente é descartado.
 * Ao desfazer, só a marca sai: bancas e convites não voltam.
 */
@Injectable()
export class DesistenciaService {
	constructor(
		@InjectConnection() private readonly sequelize: Sequelize,
		private readonly anoSemestreService: AnoSemestreService,
		private readonly avisos: AvisosTccService,
	) {}

	private async buscarTcc(idTcc: number, transaction?: Transaction): Promise<TccDesistencia> {
		const [tcc] = await this.sequelize.query<TccDesistencia>(
			`SELECT id, ano, semestre, id_curso, fase, aprovado_projeto, aprovado_tcc, desistente_em
			   FROM public.trabalho_conclusao WHERE id = :idTcc ${transaction ? "FOR UPDATE" : ""}`,
			{ replacements: { idTcc }, type: QueryTypes.SELECT, transaction },
		);
		if (!tcc) throw new HttpException({ message: "Trabalho de conclusão não encontrado" }, 404);
		return tcc;
	}

	async marcar(idTcc: number, motivo: string | null | undefined): Promise<ResultadoDesistencia> {
		const atual = await this.anoSemestreService.calcularAnoSemestreAtual();
		const agora = agoraParede();
		const desmarcadas: DefesaDesmarcada[] = [];
		const resultado: ResultadoDesistencia = { defesas_removidas: [], defesas_mantidas: [], horarios_restaurados: 0, convites_encerrados: 0 };
		let convitesEncerrados: { codigo: string; fase: number }[] = [];

		await this.sequelize.transaction(async (t) => {
			const tcc = await this.buscarTcc(idTcc, t);
			const fase = Number(tcc.fase);
			if (tcc.desistente_em) throw new HttpException({ message: "O TCC já está marcado como desistente" }, 409);
			if (fase === 2 ? tcc.aprovado_tcc : tcc.aprovado_projeto) {
				throw new HttpException({ message: "O TCC já foi aprovado nesta fase: não é possível marcar desistência" }, 409);
			}
			if (Number(tcc.ano) !== atual.ano || Number(tcc.semestre) !== atual.semestre) {
				throw new HttpException({ message: "Só é possível marcar desistência em TCC do período atual" }, 409);
			}

			const linhas = await this.sequelize.query<LinhaDefesa>(
				`SELECT membro_banca, fase, orientador, data_defesa, avaliacao, local, horarios_retirados
				   FROM public.defesa WHERE id_tcc = :idTcc`,
				{ replacements: { idTcc }, type: QueryTypes.SELECT, transaction: t },
			);
			const porFase = new Map<number, LinhaDefesa[]>();
			for (const l of linhas) porFase.set(Number(l.fase), [...(porFase.get(Number(l.fase)) ?? []), l]);

			for (const [faseDefesa, defesa] of porFase) {
				const comData = defesa.find((l) => l.data_defesa);
				const avaliada = defesa.some((l) => l.avaliacao !== null && l.avaliacao !== undefined);
				const realizada = Boolean(comData?.data_defesa && parede(comData.data_defesa) <= agora);
				if (avaliada || realizada) {
					resultado.defesas_mantidas.push(faseDefesa);
					continue;
				}

				await this.sequelize.query(`DELETE FROM public.defesa WHERE id_tcc = :idTcc AND fase = :fase`, {
					replacements: { idTcc, fase: faseDefesa },
					transaction: t,
				});
				resultado.defesas_removidas.push(faseDefesa);
				desmarcadas.push({
					fase: faseDefesa,
					antes: {
						membros: defesa.map((l) => ({ codigo: l.membro_banca, orientador: !!l.orientador })),
						data: comData?.data_defesa ? new Date(comData.data_defesa).toISOString() : null,
						local: defesa.find((l) => l.local)?.local ?? null,
					},
				});

				if (comData?.data_defesa) {
					for (const linha of defesa) {
						resultado.horarios_restaurados += await restaurarHorariosBanca(
							this.sequelize,
							{ ano: tcc.ano, semestre: tcc.semestre, id_curso: tcc.id_curso, fase: faseDefesa },
							linha.membro_banca,
							comData.data_defesa,
							lerHorariosRetirados(linha.horarios_retirados),
							t,
						);
					}
				}
			}

			if (!resultado.defesas_mantidas.includes(fase)) {
				const encerrados = await this.sequelize.query<{ codigo_docente: string }>(
					`UPDATE public.convite
					    SET aceito = false, data_feedback = now(), mensagem_feedback = :mensagem, "updatedAt" = now()
					  WHERE id_tcc = :idTcc AND fase = :fase AND orientacao = false
					    AND NOT (data_feedback IS NOT NULL AND aceito = false)
					  RETURNING codigo_docente`,
					{ replacements: { idTcc, fase, mensagem: CONVITE_ENCERRADO_DESISTENCIA }, type: QueryTypes.SELECT, transaction: t },
				);
				convitesEncerrados = encerrados.map((c) => ({ codigo: c.codigo_docente, fase }));
				resultado.convites_encerrados = encerrados.length;
			}

			await this.sequelize.query(
				`UPDATE public.trabalho_conclusao
				    SET desistente_em = now(), desistente_por = :por, motivo_desistencia = :motivo, "updatedAt" = now()
				  WHERE id = :idTcc`,
				{
					replacements: { idTcc, por: usuarioAuditoriaAtual() ?? null, motivo: motivo?.trim() || null },
					transaction: t,
				},
			);
		});

		await this.avisos.tccDesistente(idTcc, desmarcadas, convitesEncerrados);
		return resultado;
	}

	async desfazer(idTcc: number): Promise<void> {
		await this.sequelize.transaction(async (t) => {
			const tcc = await this.buscarTcc(idTcc, t);
			if (!tcc.desistente_em) throw new HttpException({ message: "O TCC não está marcado como desistente" }, 409);
			await this.sequelize.query(
				`UPDATE public.trabalho_conclusao
				    SET desistente_em = NULL, desistente_por = NULL, motivo_desistencia = NULL, "updatedAt" = now()
				  WHERE id = :idTcc`,
				{ replacements: { idTcc }, transaction: t },
			);
		});
		await this.avisos.tccReativado(idTcc);
	}
}
