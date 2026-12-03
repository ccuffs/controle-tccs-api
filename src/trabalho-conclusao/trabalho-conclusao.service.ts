import { Injectable } from "@nestjs/common";
import { TrabalhoConclusaoEntity } from "../database/entities";
import { OfertasTccService } from "../ofertas-tcc/ofertas-tcc.service";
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
	) {}

	obterTodosTrabalhosConclusao(filtros: FiltrosTrabalhoConclusao): Promise<TrabalhoConclusaoEntity[]> {
		return this.trabalhoConclusaoRepository.obterTodosTrabalhosConclusao(filtros);
	}

	obterTrabalhoConclusaoPorId(id: number): Promise<TrabalhoConclusaoEntity | null> {
		return this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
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
	 * - docente (orientador/coorientador): conteúdo, etapa, parecer e aprovação; não muda período nem matrícula;
	 * - discente dono: conteúdo, etapa e período (continuar no TCC II / importar o TCC anterior);
	 *   `aprovado_projeto: true` só se já estiver aprovado ou se tiver TCC I aprovado.
	 */
	async filtrarCamposPorPapel(
		id: number,
		dados: AtualizarTrabalhoConclusaoDto,
		papel: "equipe" | "docente" | "discente",
	): Promise<AtualizarTrabalhoConclusaoDto> {
		if (papel === "equipe") return dados;
		const conteudo: (keyof AtualizarTrabalhoConclusaoDto)[] = ["tema", "titulo", "resumo", "seminario_andamento", "etapa"];
		const permitidos =
			papel === "docente"
				? [...conteudo, "comentarios_tcc", "aprovado_projeto", "aprovado_tcc"]
				: [...conteudo, "ano", "semestre", "id_curso", "fase"];
		const filtrados = Object.fromEntries(
			Object.entries(dados).filter(([campo, valor]) => valor !== undefined && permitidos.includes(campo as keyof AtualizarTrabalhoConclusaoDto)),
		) as AtualizarTrabalhoConclusaoDto;

		if (papel === "discente" && dados.aprovado_projeto === true) {
			const atual = await this.trabalhoConclusaoRepository.obterTrabalhoConclusaoPorId(id);
			const jaAprovado = Boolean(atual?.aprovado_projeto);
			const temProjetoAprovado =
				jaAprovado || (atual ? await this.trabalhoConclusaoRepository.existeProjetoAprovado(String(atual.matricula)) : false);
			if (temProjetoAprovado) filtrados.aprovado_projeto = true;
		}
		return filtrados;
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
