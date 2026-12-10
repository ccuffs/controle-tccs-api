import { HttpException, Injectable } from "@nestjs/common";
import { MENSAGEM_TCC_DESISTENTE } from "../common/desistencia";
import { calcularMarcosTcc, type ConvitePendencia, type DefesaPendencia } from "../common/pendencias-tcc";
import { TrabalhoConclusaoEntity } from "../database/entities";
import { OfertasTccService } from "../ofertas-tcc/ofertas-tcc.service";
import { PrazosTccService } from "../ofertas-tcc/prazos-tcc.service";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AtualizarTrabalhoConclusaoDto } from "./dto/atualizar-trabalho-conclusao.dto";
import { CriarTrabalhoConclusaoDto } from "./dto/criar-trabalho-conclusao.dto";
import { FiltrosTrabalhoConclusao, TrabalhoConclusaoRepository } from "./trabalho-conclusao.repository";

@Injectable()
export class TrabalhoConclusaoService {
	constructor(
		private readonly trabalhoConclusaoRepository: TrabalhoConclusaoRepository,
		private readonly ofertasTccService: OfertasTccService,
		private readonly permissoesService: PermissoesService,
		private readonly prazosTccService: PrazosTccService,
	) {}

	obterTodosTrabalhosConclusao(filtros: FiltrosTrabalhoConclusao): Promise<TrabalhoConclusaoEntity[]> {
		return this.trabalhoConclusaoRepository.obterTodosTrabalhosConclusao(filtros);
	}

	obterTrabalhoConclusaoPorId(id: number): Promise<TrabalhoConclusaoEntity | null> {
		return this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
	}

	/**
	 * Prazos da jornada do TCC: cada marco da fase com prazo, cumprimento (pela evidência) e atraso,
	 * pela mesma regra do acompanhamento e do dashboard (calcularMarcosTcc). Recebe o TCC de
	 * obterTrabalhoConclusaoPorId, que já traz orientações, convites e defesas.
	 */
	async prazosDoTcc(trabalho: TrabalhoConclusaoEntity) {
		const t = trabalho.toJSON() as TrabalhoConclusaoEntity & {
			orientacoes?: { orientador: boolean }[];
			convites?: ConvitePendencia[];
			defesas?: DefesaPendencia[];
		};
		const fase = Number(t.fase);
		const prazos = await this.prazosTccService.contexto([t]);
		return calcularMarcosTcc({
			fase,
			etapa: t.etapa === null || t.etapa === undefined ? 0 : Number(t.etapa),
			temOrientador: (t.orientacoes || []).some((o) => o.orientador),
			convites: t.convites || [],
			defesas: t.defesas || [],
			tema: t.tema ?? null,
			titulo: t.titulo ?? null,
			resumo: t.resumo ?? null,
			aprovado: fase === 2 ? Boolean(t.aprovado_tcc) : Boolean(t.aprovado_projeto),
			prazos: prazos.prazosDe(t),
			periodoAtual: prazos.periodoAtual(t),
			hoje: prazos.hoje,
			desistente: Boolean(t.desistente_em),
		});
	}

	buscarPorDiscente(matricula: string): Promise<TrabalhoConclusaoEntity | null> {
		return this.trabalhoConclusaoRepository.buscarPorDiscente(matricula);
	}

	/**
	 * Porta de `buscarTrabalhoPorDiscenteOfertaAtual` (trabalho-conclusao-service.js). A oferta atual
	 * é a de cada curso do discente (TCCs e `usuario_curso`), não a última oferta de qualquer curso.
	 */
	async buscarPorDiscenteOfertaAtual(matricula: string): Promise<TrabalhoConclusaoEntity | null> {
		const cursos = await this.permissoesService.cursosDoDiscente(matricula);
		const ofertas = (
			await Promise.all((cursos.length ? cursos : [undefined]).map((c) => this.ofertasTccService.obterUltimaOfertaTcc(c)))
		).filter((o): o is NonNullable<typeof o> => o !== null);

		if (ofertas.length === 0) {
			throw new Error("Nenhuma oferta TCC encontrada no sistema");
		}

		// O período tem uma oferta por fase (TCC I e TCC II), mas a "última oferta" é uma linha só:
		// busca o TCC do discente no período, em qualquer fase (antes, quem estava no TCC II recebia 404).
		ofertas.sort((a, b) => b.ano - a.ano || b.semestre - a.semestre);
		for (const oferta of ofertas) {
			const trabalho = await this.trabalhoConclusaoRepository.buscarPorDiscenteNoPeriodo(
				matricula,
				oferta.ano,
				oferta.semestre,
				Number(oferta.id_curso),
			);
			if (trabalho) return trabalho;
		}
		return null;
	}

	async criarTrabalhoConclusao(dados: CriarTrabalhoConclusaoDto): Promise<TrabalhoConclusaoEntity> {
		return this.trabalhoConclusaoRepository.criarTrabalhoConclusao(dados);
	}

	/**
	 * Campos que cada papel pode gravar no TCC; os demais são descartados sem erro (o front do
	 * discente envia o objeto inteiro do TCC). A coordenação/administração grava tudo.
	 * - docente (orientador/coorientador): conteúdo, etapa e parecer; a aprovação (`aprovado_projeto`,
	 *   `aprovado_tcc`) só o orientador principal. Não muda período nem matrícula;
	 * - discente dono: conteúdo, etapa e período (continuar no TCC II / importar o TCC anterior);
	 *   `aprovado_projeto: true` só se já estiver aprovado ou se tiver TCC I aprovado.
	 * Docente e discente não gravam em TCC desistente (409); a equipe grava.
	 */
	async filtrarCamposPorPapel(
		id: number,
		dados: AtualizarTrabalhoConclusaoDto,
		papel: "equipe" | "docente" | "discente",
		orientadorPrincipal = false,
	): Promise<AtualizarTrabalhoConclusaoDto> {
		if (papel === "equipe") return dados;
		const conteudo: (keyof AtualizarTrabalhoConclusaoDto)[] = ["tema", "titulo", "resumo", "seminario_andamento", "etapa"];
		const permitidos =
			papel === "docente"
				? [...conteudo, "comentarios_tcc", ...(orientadorPrincipal ? (["aprovado_projeto", "aprovado_tcc"] as const) : [])]
				: [...conteudo, "ano", "semestre", "id_curso", "fase"];
		const filtrados = Object.fromEntries(
			Object.entries(dados).filter(([campo, valor]) => valor !== undefined && permitidos.includes(campo as keyof AtualizarTrabalhoConclusaoDto)),
		) as AtualizarTrabalhoConclusaoDto;

		const atual = await this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
		if (!atual) return filtrados; // o update não acha a linha e a rota responde 404
		if (atual.desistente_em) throw new HttpException({ message: MENSAGEM_TCC_DESISTENTE }, 409);

		if (papel === "discente") {

			// Mudança de período, curso ou fase (o front reenvia os valores atuais nas demais gravações).
			const camposPeriodo = ["ano", "semestre", "id_curso", "fase"] as const;
			if (camposPeriodo.some((c) => filtrados[c] !== undefined && Number(filtrados[c]) !== Number(atual[c]))) {
				await this.exigirPeriodoDoDiscente(
					{
						ano: filtrados.ano ?? atual.ano,
						semestre: filtrados.semestre ?? atual.semestre,
						id_curso: filtrados.id_curso ?? atual.id_curso,
						fase: filtrados.fase ?? atual.fase,
					},
					String(atual.matricula),
					Boolean(atual.aprovado_projeto), // o próprio TCC aprovado no projeto segue para o TCC II
				);
			}

			if (dados.aprovado_projeto === true) {
				const temProjetoAprovado =
					Boolean(atual.aprovado_projeto) || (await this.trabalhoConclusaoRepository.existeProjetoAprovado(String(atual.matricula)));
				if (temProjetoAprovado) filtrados.aprovado_projeto = true;
			}
		}
		return filtrados;
	}

	/**
	 * O discente só cria o TCC, ou o leva (continuar no TCC II, importar o anterior), na oferta atual
	 * do curso, e só fica no TCC II com o projeto (TCC I) aprovado. Sem isso, ele mudaria o próprio
	 * TCC para qualquer período ou fase pelo console.
	 */
	async exigirPeriodoDoDiscente(
		alvo: { ano: number; semestre: number; id_curso: number; fase: number },
		matricula: string,
		projetoAprovado = false,
	): Promise<void> {
		const negar = (motivo: string) => {
			throw new HttpException({ message: `Permissão negada: ${motivo}` }, 403);
		};
		const oferta = await this.ofertasTccService.obterUltimaOfertaTcc(Number(alvo.id_curso));
		if (!oferta || Number(oferta.id_curso) !== Number(alvo.id_curso) || oferta.ano !== Number(alvo.ano) || oferta.semestre !== Number(alvo.semestre)) {
			negar("o TCC só pode ficar na oferta atual do curso");
		}
		const fase = Number(alvo.fase);
		if (fase !== 1 && fase !== 2) negar("fase inválida");
		if (fase === 2 && !projetoAprovado && !(await this.trabalhoConclusaoRepository.existeProjetoAprovado(matricula))) {
			negar("o TCC II exige o projeto (TCC I) aprovado");
		}
	}

	async atualizarTrabalhoConclusao(
		id: number,
		dados: AtualizarTrabalhoConclusaoDto,
	): Promise<TrabalhoConclusaoEntity | null> {
		// Nada a gravar depois do filtro por papel: devolve o TCC como está.
		if (Object.keys(dados).length === 0) return this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
		const sucesso = await this.trabalhoConclusaoRepository.atualizarTrabalhoConclusao(id, dados);
		if (!sucesso) {
			return null;
		}
		return this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
	}

	deletarTrabalhoConclusao(id: number): Promise<boolean> {
		return this.trabalhoConclusaoRepository.deletarTrabalhoConclusao(id);
	}
}
