import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { ForeignKeyConstraintError } from "sequelize";
import { Sequelize } from "sequelize-typescript";
import { AnoSemestreService } from "../ano-semestre/ano-semestre.service";
import { TemaTccEntity } from "../database/entities";
import { AtualizarTemaTccDto } from "./dto/atualizar-tema-tcc.dto";
import { AtualizarVagasDto } from "./dto/atualizar-vagas.dto";
import { CriarTemaTccDto } from "./dto/criar-tema-tcc.dto";
import { ChaveVagas, FASE_VAGAS, TemasTccRepository } from "./temas-tcc.repository";

/** Período das vagas (docente_oferta, vaga_area_oferta, vaga_tema_oferta); os temas em si não têm período. */
export interface PeriodoTemas {
	ano: number;
	semestre: number;
}

/** Converte ?ano&semestre (ou campos do corpo) num período; exige os dois, senão vale o atual. */
export function periodoTemas(ano?: string | number, semestre?: string | number): PeriodoTemas | undefined {
	const a = Number(ano);
	const s = Number(semestre);
	return Number.isInteger(a) && a > 0 && (s === 1 || s === 2) ? { ano: a, semestre: s } : undefined;
}

/** Vagas disponíveis de um tema: o menor dos níveis definidos (tema, área e o geral, que sempre existe). */
export function vagasDisponiveis(geral: number, area: number | null, tema: number | null): number {
	return Math.max(0, Math.min(geral, area ?? Infinity, tema ?? Infinity));
}

@Injectable()
export class TemasTccService {
	constructor(
		private readonly temasTccRepository: TemasTccRepository,
		private readonly anoSemestreService: AnoSemestreService,
		@InjectConnection() private readonly sequelize: Sequelize,
	) {}

	/** Período informado pelo seletor do front ou, sem ele, o período atual. */
	private async resolverPeriodo(periodo?: PeriodoTemas): Promise<{ ano: number; semestre: number }> {
		return periodo ?? this.anoSemestreService.calcularAnoSemestreAtual();
	}

	obterTodosTemasTcc(): Promise<TemaTccEntity[]> {
		return this.temasTccRepository.obterTodosTemasTcc();
	}

	/**
	 * Acrescenta a cada tema as vagas do período: vagasOferta (geral do docente), vagasArea e vagasTema
	 * (limites próprios, null = segue o nível de cima), vagasDisponiveis (o menor deles) e vagasOcupadas
	 * (orientandos do docente no TCC I do curso/período).
	 */
	private async comVagas(temas: TemaTccEntity[], idCurso: string, periodo?: PeriodoTemas): Promise<Record<string, unknown>[]> {
		const { ano, semestre } = await this.resolverPeriodo(periodo);
		const chave: ChaveVagas = { ano, semestre, id_curso: parseInt(idCurso, 10) };
		const { areas, temas: vagasTemas } = await this.temasTccRepository.vagasAreasETemas(chave);

		const porDocente = new Map<string, Promise<[number, number]>>();
		const doDocente = (codigo: string) => {
			if (!porDocente.has(codigo)) {
				porDocente.set(
					codigo,
					Promise.all([
						this.temasTccRepository
							.buscarOfertaDocente(ano, semestre, idCurso, codigo, FASE_VAGAS)
							.then((o) => (o ? Number(o.vagas) : 0)),
						this.temasTccRepository.contarOrientandosNaOferta(codigo, idCurso, ano, semestre, FASE_VAGAS),
					]),
				);
			}
			return porDocente.get(codigo) as Promise<[number, number]>;
		};

		return Promise.all(
			temas.map(async (tema) => {
				const temaData = tema.toJSON() as Record<string, unknown>;
				const [geral, ocupadas] = await doDocente(tema.codigo_docente);
				const vagasArea = areas.get(Number(tema.id_area_tcc)) ?? null;
				const vagasTema = vagasTemas.get(Number(tema.id)) ?? null;
				temaData.vagasOferta = geral;
				temaData.vagasOcupadas = ocupadas;
				temaData.vagasArea = vagasArea;
				temaData.vagasTema = vagasTema;
				temaData.vagasDisponiveis = vagasDisponiveis(geral, vagasArea, vagasTema);
				return temaData;
			}),
		);
	}

	async obterTemasTccPorCurso(idCurso: string, periodo?: PeriodoTemas): Promise<Record<string, unknown>[]> {
		const temas = await this.temasTccRepository.obterTemasTccPorCurso(idCurso);
		return this.comVagas(temas, idCurso, periodo);
	}

	obterTemasTccPorDocente(codigo: string): Promise<TemaTccEntity[]> {
		return this.temasTccRepository.obterTemasTccPorDocente(codigo);
	}

	async obterTemasTccPorDocenteECurso(
		codigo: string,
		idCurso: string,
		periodo?: PeriodoTemas,
	): Promise<Record<string, unknown>[]> {
		const temas = await this.temasTccRepository.obterTemasTccPorDocenteECurso(codigo, idCurso);
		return this.comVagas(temas, idCurso, periodo);
	}

	criarTemaTcc(dados: CriarTemaTccDto): Promise<TemaTccEntity> {
		return this.temasTccRepository.criarTemaTcc(dados);
	}

	atualizarTemaTcc(dados: AtualizarTemaTccDto): Promise<boolean> {
		return this.temasTccRepository.atualizarTemaTcc(dados.id, dados);
	}

	deletarTemaTcc(id: number): Promise<boolean> {
		return this.temasTccRepository.deletarTemaTcc(id);
	}

	/**
	 * Grava as vagas do docente no curso/período (TCC I): o geral (`vagas`) e os limites próprios de
	 * áreas e temas (null apaga). Áreas e temas precisam ser do docente. Tudo ou nada.
	 */
	async atualizarVagas(codigoDocente: string, idCurso: string, dados: AtualizarVagasDto): Promise<void> {
		const { ano, semestre } = await this.resolverPeriodo(periodoTemas(dados.ano, dados.semestre));
		const chave: ChaveVagas = { ano, semestre, id_curso: parseInt(idCurso, 10) };
		const areas = dados.areas ?? [];
		const temas = dados.temas ?? [];

		const donos = await this.temasTccRepository.donosAreasETemas(
			areas.map((a) => a.id_area_tcc),
			temas.map((t) => t.id_tema_tcc),
		);
		const alheia = areas.some((a) => donos.areas.get(a.id_area_tcc) !== codigoDocente);
		const alheio = temas.some((t) => donos.temas.get(t.id_tema_tcc) !== codigoDocente);
		if (alheia || alheio) {
			throw new HttpException({ message: "Só é possível definir vagas para áreas e temas do próprio docente" }, 400);
		}

		try {
			await this.sequelize.transaction(async (transaction) => {
				if (dados.vagas !== undefined && dados.vagas !== null) {
					await this.temasTccRepository.gravarVagasDocente(chave, codigoDocente, dados.vagas, transaction);
				}
				for (const a of areas) await this.temasTccRepository.gravarVagasArea(chave, a.id_area_tcc, a.vagas, transaction);
				for (const t of temas) await this.temasTccRepository.gravarVagasTema(chave, t.id_tema_tcc, t.vagas, transaction);
			});
		} catch (erro) {
			if (erro instanceof ForeignKeyConstraintError) {
				throw new HttpException(
					{ message: `Não há oferta de TCC I deste curso em ${ano}/${semestre}: cadastre a oferta antes das vagas` },
					400,
				);
			}
			throw erro;
		}
	}
}
