import { HttpException, Injectable } from "@nestjs/common";
import { AnoSemestreService } from "../ano-semestre/ano-semestre.service";
import { ForeignKeyConstraintError } from "sequelize";
import { hojeIso, marcosDaFase } from "../common/prazos-tcc";
import { OfertaTccEntity, PrazoEtapaTccEntity } from "../database/entities";
import { CriarOfertaTccDto } from "./dto/criar-oferta-tcc.dto";
import { PrazoMarcoDto } from "./dto/salvar-prazos.dto";
import { OfertaTccChave, OfertasTccRepository, VagasCopiadas } from "./ofertas-tcc.repository";
import { FiltrosPrazos, PrazosEtapaRepository } from "./prazos-etapa.repository";

/** "1 TCC vinculado" / "49 TCCs vinculados". */
function plural(n: number, singular: string, plural: string): string {
	return `${n} ${n === 1 ? singular : plural}`;
}

export interface FiltrosOfertaTcc {
	ano?: string;
	semestre?: string;
	id_curso?: string;
	fase?: string;
}

@Injectable()
export class OfertasTccService {
	constructor(
		private readonly ofertasTccRepository: OfertasTccRepository,
		private readonly anoSemestreService: AnoSemestreService,
		private readonly prazosEtapaRepository: PrazosEtapaRepository,
	) {}

	async obterTodasOfertasTcc(filtros: FiltrosOfertaTcc): Promise<OfertaTccEntity[]> {
		const { ano, semestre, id_curso, fase } = filtros;
		const whereClause: Record<string, number> = {};

		if (ano) whereClause.ano = parseInt(ano, 10);
		if (semestre) whereClause.semestre = parseInt(semestre, 10);
		if (id_curso) whereClause.id_curso = parseInt(id_curso, 10);
		if (fase) whereClause.fase = parseInt(fase, 10);

		return this.comVagasCadastradas(await this.ofertasTccRepository.buscarOfertasTcc(whereClause));
	}

	/** Acrescenta `vagasCadastradas` (geral + áreas + temas) às ofertas de TCC I, para o aviso ao fechar. */
	private async comVagasCadastradas(ofertas: OfertaTccEntity[]): Promise<OfertaTccEntity[]> {
		const contagem = await this.ofertasTccRepository.contarVagasPorOferta(ofertas);
		for (const o of ofertas) {
			if (Number(o.fase) === 1) o.setDataValue("vagasCadastradas" as never, (contagem.get(`${o.ano}-${o.semestre}-${o.id_curso}`) ?? 0) as never);
		}
		return ofertas;
	}

	obterOfertaTccPorChave(chave: OfertaTccChave): Promise<OfertaTccEntity | null> {
		return this.ofertasTccRepository.buscarOfertaTccPorChave(chave);
	}

	/** Cria a oferta; a de TCC I já recebe as vagas do curso no período anterior (ver copiarVagasDoPeriodo). */
	async criarOfertaTcc(dados: CriarOfertaTccDto): Promise<{ vagasCopiadas?: VagasCopiadas & { de: string } }> {
		const chave: OfertaTccChave = {
			ano: dados.ano,
			semestre: dados.semestre,
			id_curso: dados.id_curso,
			fase: dados.fase,
		};

		const ofertaExistente = await this.ofertasTccRepository.verificarOfertaExistente(chave);

		if (ofertaExistente) {
			throw new HttpException({ message: "Já existe uma oferta TCC para este período, curso e fase" }, 400);
		}
		if (dados.fase !== 1 && dados.fase !== 2) {
			throw new HttpException({ message: "Dados inválidos: fase." }, 400);
		}
		const periodo = await this.anoSemestreService.buscarPeriodo(dados.ano, dados.semestre);
		if (!periodo) {
			throw new HttpException({ message: `O período ${dados.ano}/${dados.semestre} não está cadastrado.` }, 400);
		}
		// Período encerrado não recebe oferta nova (coordenação e administrador).
		if (String(periodo.fim).slice(0, 10) < hojeIso()) {
			throw new HttpException(
				{ message: `O período ${dados.ano}/${dados.semestre} já terminou; não é possível abrir oferta.` },
				400,
			);
		}

		const origem = dados.semestre === 2 ? { ano: dados.ano, semestre: 1 } : { ano: dados.ano - 1, semestre: 2 };
		try {
			return await this.ofertasTccRepository.transacao(async (transaction) => {
				await this.ofertasTccRepository.criarOfertaTcc(chave, transaction);
				if (dados.fase !== 1) return {};
				const copiadas = await this.ofertasTccRepository.copiarVagasDoPeriodo(chave, origem, transaction);
				return { vagasCopiadas: { ...copiadas, de: `${origem.ano}/${origem.semestre}` } };
			});
		} catch (erro) {
			if (erro instanceof ForeignKeyConstraintError) {
				throw new HttpException({ message: "Curso não encontrado" }, 400);
			}
			throw erro;
		}
	}

	async atualizarOfertaTcc(chave: OfertaTccChave, dados: Partial<OfertaTccEntity>): Promise<boolean> {
		const updatedRowsCount = await this.ofertasTccRepository.atualizarOfertaTcc(chave, dados);
		return updatedRowsCount > 0;
	}

	async deletarOfertaTcc(chave: OfertaTccChave): Promise<void> {
		const trabalhosVinculados = await this.ofertasTccRepository.contarTrabalhosVinculados(chave);

		if (trabalhosVinculados > 0) {
			throw new HttpException(
				{
					message: `Não é possível fechar a oferta: há ${plural(trabalhosVinculados, "TCC vinculado", "TCCs vinculados")}.`,
				},
				400,
			);
		}

		// As vagas (geral, áreas e temas) não bloqueiam: saem junto com a oferta (o front avisa antes).
		const { disponibilidades } = await this.ofertasTccRepository.contarOutrosVinculos(chave);
		if (disponibilidades > 0) {
			throw new HttpException(
				{
					message: `Não é possível fechar a oferta: há ${plural(disponibilidades, "disponibilidade de banca vinculada", "disponibilidades de banca vinculadas")}.`,
				},
				400,
			);
		}

		const deleted = await this.ofertasTccRepository.deletarOfertaTcc(chave);

		if (!deleted) {
			throw new HttpException({ message: "Oferta TCC não encontrada" }, 404);
		}
	}

	async obterOfertasAtivas(): Promise<OfertaTccEntity[]> {
		const { ano: anoAtual } = await this.anoSemestreService.calcularAnoSemestreAtual();
		return this.ofertasTccRepository.buscarOfertasAtivas(anoAtual - 1);
	}

	/**
	 * Última oferta até o período atual (do curso, se informado). Sem nenhuma até o período atual,
	 * cai na mais recente que existir (comportamento anterior), para não deixar o front sem oferta.
	 */
	async obterUltimaOfertaTcc(idCurso?: number): Promise<OfertaTccEntity | null> {
		const atual = await this.anoSemestreService.calcularAnoSemestreAtual();
		const curso = idCurso && Number.isInteger(idCurso) ? idCurso : undefined;
		return (
			(await this.ofertasTccRepository.buscarUltimaOfertaTcc({ idCurso: curso, ate: atual })) ??
			(await this.ofertasTccRepository.buscarUltimaOfertaTcc({ idCurso: curso }))
		);
	}

	obterPrazos(filtros: FiltrosPrazos): Promise<PrazoEtapaTccEntity[]> {
		return this.prazosEtapaRepository.buscar(filtros);
	}

	/**
	 * Substitui os prazos da oferta. Cada marco precisa ser da fase e aparecer uma vez só; data
	 * `null` remove o prazo. Os prazos só sinalizam atraso: datas fora do período são aceitas.
	 */
	async salvarPrazos(chave: OfertaTccChave, prazos: PrazoMarcoDto[]): Promise<PrazoEtapaTccEntity[]> {
		if (!(await this.ofertasTccRepository.verificarOfertaExistente(chave))) {
			throw new HttpException({ message: "Oferta TCC não encontrada" }, 404);
		}
		const validos = new Set(marcosDaFase(chave.fase).map((m) => m.marco));
		const vistos = new Set<string>();
		const gravar: { marco: string; data_limite: string }[] = [];
		for (const p of prazos) {
			if (!validos.has(p.marco as never) || vistos.has(p.marco)) {
				throw new HttpException({ message: `Dados inválidos: marco ${p.marco}.` }, 400);
			}
			vistos.add(p.marco);
			if (p.data_limite) {
				const d = new Date(`${p.data_limite}T00:00:00Z`);
				if (Number.isNaN(d.getTime()) || !d.toISOString().startsWith(p.data_limite)) {
					throw new HttpException({ message: `Dados inválidos: data_limite de ${p.marco}.` }, 400);
				}
				gravar.push({ marco: p.marco, data_limite: p.data_limite });
			}
		}
		await this.prazosEtapaRepository.substituir(chave, gravar);
		return this.prazosEtapaRepository.buscar(chave);
	}
}
