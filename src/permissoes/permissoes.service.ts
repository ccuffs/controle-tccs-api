import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op } from "sequelize";
import {
	BancaCursoEntity,
	ConviteEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteEntity,
	GrupoEntity,
	OrientacaoEntity,
	OrientadorCursoEntity,
	PermissaoEntity,
	TemaTccEntity,
	TrabalhoConclusaoEntity,
	UsuarioCursoEntity,
} from "../database/entities";
import { Permissoes } from "./permissoes.enum";
import { PermissoesRepository } from "./permissoes.repository";

export interface PermissaoConsolidada {
	id: number;
	nome: unknown;
	descricao: string | null;
	leitura: boolean;
	edicao: boolean;
	grupos: { id: number; nome: string }[];
}

@Injectable()
export class PermissoesService {
	constructor(
		private readonly permissoesRepository: PermissoesRepository,
		@InjectModel(DicenteEntity) private readonly dicenteModel: typeof DicenteEntity,
		@InjectModel(TrabalhoConclusaoEntity) private readonly tccModel: typeof TrabalhoConclusaoEntity,
		@InjectModel(DocenteEntity) private readonly docenteModel: typeof DocenteEntity,
		@InjectModel(OrientacaoEntity) private readonly orientacaoModel: typeof OrientacaoEntity,
		@InjectModel(UsuarioCursoEntity) private readonly usuarioCursoModel: typeof UsuarioCursoEntity,
		@InjectModel(OrientadorCursoEntity) private readonly orientadorCursoModel: typeof OrientadorCursoEntity,
		@InjectModel(BancaCursoEntity) private readonly bancaCursoModel: typeof BancaCursoEntity,
		@InjectModel(TemaTccEntity) private readonly temaModel: typeof TemaTccEntity,
		@InjectModel(DefesaEntity) private readonly defesaModel: typeof DefesaEntity,
		@InjectModel(ConviteEntity) private readonly conviteModel: typeof ConviteEntity,
	) {}

	async buscarPermissoesDoUsuario(userId: string): Promise<PermissaoConsolidada[]> {
		const usuario = await this.permissoesRepository.buscarUsuarioComGruposEPermissoes(userId);

		if (!usuario) {
			throw new Error("Usuário não encontrado");
		}

		const permissoesConsolidadas = new Map<number, PermissaoConsolidada>();

		const grupos = (usuario.get("grupos") as GrupoEntity[] | undefined) ?? [];
		for (const grupo of grupos) {
			const permissoes = (grupo.get("permissoes") as PermissaoEntity[] | undefined) ?? [];
			for (const permissao of permissoes) {
				const permissaoId = permissao.id;

				if (!permissoesConsolidadas.has(permissaoId)) {
					permissoesConsolidadas.set(permissaoId, {
						id: permissao.id,
						nome: (permissao as unknown as { nome?: unknown }).nome,
						descricao: permissao.descricao,
						leitura: true,
						edicao: true,
						grupos: [],
					});
				}

				const permissaoConsolidada = permissoesConsolidadas.get(permissaoId)!;

				if (!permissaoConsolidada.grupos.find((g) => g.id === grupo.id)) {
					permissaoConsolidada.grupos.push({ id: grupo.id, nome: grupo.nome });
				}
			}
		}

		return Array.from(permissoesConsolidadas.values());
	}

	async verificarPermissao(userId: string, nomePermissao: string, acao: "leitura" | "edicao" = "leitura"): Promise<boolean> {
		try {
			const permissoes = await this.buscarPermissoesDoUsuario(userId);
			const permissao = permissoes.find((p) => p.nome === nomePermissao);

			if (!permissao) {
				return false;
			}

			return permissao[acao] === true;
		} catch {
			return false;
		}
	}

	async verificarConsultaTodos(userId: string): Promise<boolean> {
		const usuario = await this.permissoesRepository.buscarUsuarioComGrupos(userId);

		if (!usuario) {
			return false;
		}

		const grupos = (usuario.get("grupos") as GrupoEntity[] | undefined) ?? [];
		return grupos.length > 0;
	}

	async buscarGruposDoUsuario(userId: string): Promise<GrupoEntity[]> {
		const usuario = await this.permissoesRepository.buscarUsuarioComGrupos(userId);

		if (!usuario) {
			throw new Error("Usuário não encontrado");
		}

		return (usuario.get("grupos") as GrupoEntity[] | undefined) ?? [];
	}

	async buscarTodasPermissoes(): Promise<PermissaoEntity[]> {
		return this.permissoesRepository.buscarTodasPermissoes();
	}

	async buscarTodosGrupos(): Promise<GrupoEntity[]> {
		return this.permissoesRepository.buscarTodosGrupos();
	}

	/** Retorna a matrícula do discente vinculado ao userId, ou null se não for discente. */
	async buscarMatriculaDoUsuario(userId: string): Promise<string | null> {
		const dicente = await this.dicenteModel.findOne({
			where: { id_usuario: userId },
			attributes: ["matricula"],
		});
		return dicente?.matricula ?? null;
	}

	/** Verifica se o usuário possui uma permissão específica pelo seu ID numérico. */
	async usuarioTemPermissaoId(userId: string, permissaoId: number): Promise<boolean> {
		const permissoes = await this.buscarPermissoesDoUsuario(userId);
		return permissoes.some((p) => p.id === permissaoId);
	}

	/** Ids de todos os TCCs da matrícula (TCC I e TCC II, de qualquer período), do mais recente ao mais antigo. */
	async buscarIdsTccPorMatricula(matricula: string): Promise<number[]> {
		const tccs = await this.tccModel.findAll({
			where: { matricula },
			order: [
				["ano", "DESC"],
				["semestre", "DESC"],
				["id", "DESC"],
			],
			attributes: ["id"],
		});
		return tccs.map((t) => t.id as number);
	}

	/** Verifica se o TCC com o id fornecido pertence ao discente com a matrícula informada. */
	async verificarPropriedadeTcc(idTcc: number, matricula: string): Promise<boolean> {
		const tcc = await this.tccModel.findOne({
			where: { id: idTcc, matricula },
			attributes: ["id"],
		});
		return tcc !== null;
	}

	/**
	 * Cursos que o usuário enxerga com as permissões "ver todos": `null` para o administrador
	 * (todos os cursos); para os demais (coordenação), só os cursos vinculados em `usuario_curso`.
	 */
	async cursosDoEscopo(userId: string): Promise<number[] | null> {
		const grupos = await this.buscarGruposDoUsuario(userId).catch(() => [] as GrupoEntity[]);
		if (grupos.some((g) => g.id === Permissoes.GRUPOS.ADMIN)) return null;
		return this.cursosVinculados(userId);
	}

	/**
	 * Escopo de curso da coordenação: `null` quando não há restrição (administrador, ou quem não é
	 * coordenação); para a coordenação (PROFESSOR_CCR sem ADMIN), os cursos vinculados ao usuário.
	 */
	async cursosDaCoordenacao(userId: string): Promise<number[] | null> {
		const grupos = await this.buscarGruposDoUsuario(userId).catch(() => [] as GrupoEntity[]);
		if (grupos.some((g) => g.id === Permissoes.GRUPOS.ADMIN)) return null;
		if (!grupos.some((g) => g.id === Permissoes.GRUPOS.PROFESSOR_CCR)) return null;
		return this.cursosVinculados(userId);
	}

	/** Cursos vinculados ao usuário em `usuario_curso`. */
	cursosDoUsuario(userId: string): Promise<number[]> {
		return this.cursosVinculados(userId);
	}

	private async cursosVinculados(userId: string): Promise<number[]> {
		const linhas = await this.usuarioCursoModel.findAll({ attributes: ["id_curso"], where: { id_usuario: userId }, raw: true });
		return [...new Set((linhas as unknown as { id_curso: number }[]).map((l) => Number(l.id_curso)))];
	}

	/** Código do docente vinculado ao usuário (null se não for docente). */
	async codigoDocenteDoUsuario(userId: string): Promise<string | null> {
		const docente = await this.docenteModel.findOne({ attributes: ["codigo"], where: { id_usuario: userId } });
		return docente?.codigo ?? null;
	}

	/** Curso do TCC (null se não existir). */
	async cursoDoTcc(idTcc: number): Promise<number | null> {
		if (!Number.isInteger(idTcc)) return null;
		const tcc = await this.tccModel.findByPk(idTcc, { attributes: ["id_curso"] });
		return tcc ? Number(tcc.id_curso) : null;
	}

	/** Cursos em que o discente tem TCC. */
	/**
	 * Cursos do discente: os dos TCCs e, para quem ainda não tem TCC (recém-cadastrado), os vinculados
	 * ao usuário dele em `usuario_curso`.
	 */
	async cursosDoDiscente(matricula: string): Promise<number[]> {
		const linhas = (await this.tccModel.findAll({ attributes: ["id_curso"], where: { matricula }, raw: true })) as unknown as {
			id_curso: number;
		}[];
		const cursos = linhas.map((l) => Number(l.id_curso));
		const dicente = await this.dicenteModel.findByPk(matricula, { attributes: ["id_usuario"] });
		if (dicente?.id_usuario) cursos.push(...(await this.cursosVinculados(dicente.id_usuario)));
		return [...new Set(cursos)];
	}

	/** Cursos em que o docente está vinculado como orientador ou banca. */
	async cursosDoDocente(codigo: string): Promise<number[]> {
		const [orientador, banca] = await Promise.all([
			this.orientadorCursoModel.findAll({ attributes: ["id_curso"], where: { codigo_docente: codigo }, raw: true }),
			this.bancaCursoModel.findAll({ attributes: ["id_curso"], where: { codigo_docente: codigo }, raw: true }),
		]);
		const linhas = [...orientador, ...banca] as unknown as { id_curso: number }[];
		return [...new Set(linhas.map((l) => Number(l.id_curso)))];
	}

	/** Códigos dos docentes vinculados como orientador ou banca a algum dos cursos informados. */
	async docentesVinculadosAosCursos(cursos: number[]): Promise<Set<string>> {
		if (cursos.length === 0) return new Set();
		const onde = { where: { id_curso: cursos }, attributes: ["codigo_docente"], raw: true };
		const [orientador, banca] = await Promise.all([this.orientadorCursoModel.findAll(onde), this.bancaCursoModel.findAll(onde)]);
		const linhas = [...orientador, ...banca] as unknown as { codigo_docente: string }[];
		return new Set(linhas.map((l) => String(l.codigo_docente)));
	}

	/**
	 * Leitura da disponibilidade de banca de um docente. Coordenação e administrador: sim (o curso da
	 * coordenação é limitado pelo EscopoCursoGuard). A própria: sim. Outro docente: só em curso em que
	 * o usuário é orientador/banca ou orienta/coorienta algum TCC. Discente: só os docentes com
	 * orientação ou convite nos seus TCCs (orientador e banca, para agendar a defesa).
	 */
	async podeVerDisponibilidade(userId: string, codigoAlvo: string, idCurso: number | null): Promise<boolean> {
		if (await this.ehCoordenacaoOuAdmin(userId)) return true;

		const meuCodigo = await this.codigoDocenteDoUsuario(userId);
		if (meuCodigo) {
			if (meuCodigo === codigoAlvo) return true;
			if (idCurso === null || !Number.isInteger(idCurso)) return false;
			if ((await this.cursosDoDocente(meuCodigo)).includes(idCurso)) return true;
			const orientacoes = (await this.orientacaoModel.findAll({
				attributes: ["id_tcc"],
				where: { codigo_docente: meuCodigo },
				raw: true,
			})) as unknown as { id_tcc: number }[];
			if (orientacoes.length === 0) return false;
			const tcc = await this.tccModel.findOne({
				attributes: ["id"],
				where: { id: orientacoes.map((o) => o.id_tcc), id_curso: idCurso },
			});
			return tcc !== null;
		}

		const matricula = await this.buscarMatriculaDoUsuario(userId);
		if (!matricula) return false;
		const tccs = (await this.tccModel.findAll({
			attributes: ["id"],
			where: { matricula, ...(idCurso !== null && Number.isInteger(idCurso) ? { id_curso: idCurso } : {}) },
			raw: true,
		})) as unknown as { id: number }[];
		if (tccs.length === 0) return false;
		const idsTcc = tccs.map((t) => t.id);
		const [orientacao, convite] = await Promise.all([
			this.orientacaoModel.findOne({ attributes: ["id"], where: { id_tcc: idsTcc, codigo_docente: codigoAlvo } }),
			this.conviteModel.findOne({ attributes: ["id_tcc"], where: { id_tcc: idsTcc, codigo_docente: codigoAlvo } }),
		]);
		return orientacao !== null || convite !== null;
	}

	/** Docente dono do tema (null se o tema não existir). */
	async docenteDoTema(idTema: number): Promise<string | null> {
		if (!Number.isInteger(idTema)) return null;
		const tema = await this.temaModel.findByPk(idTema, { attributes: ["codigo_docente"] });
		return tema?.codigo_docente ?? null;
	}

	/** TCC da orientação (null se a orientação não existir). */
	async tccDaOrientacao(idOrientacao: number): Promise<number | null> {
		if (!Number.isInteger(idOrientacao)) return null;
		const orientacao = await this.orientacaoModel.findByPk(idOrientacao, { attributes: ["id_tcc"] });
		return orientacao ? Number(orientacao.id_tcc) : null;
	}

	/**
	 * Acesso da equipe a um TCC de outra pessoa: quem tem a permissão "ver todos" informada, dentro
	 * dos próprios cursos (administrador: todos), ou o orientador/coorientador do TCC.
	 */
	async podeVerTccDaEquipe(userId: string, idTcc: number, permissaoTodos: number): Promise<boolean> {
		if (!Number.isInteger(idTcc)) return false;
		if (await this.usuarioTemPermissaoId(userId, permissaoTodos)) {
			const cursos = await this.cursosDoEscopo(userId);
			if (cursos === null) return true;
			const tcc = await this.tccModel.findByPk(idTcc, { attributes: ["id_curso"] });
			if (tcc && cursos.includes(Number(tcc.id_curso))) return true;
		}
		return this.docenteVinculadoAoTcc(userId, idTcc);
	}

	/**
	 * Coordenação (PROFESSOR_CCR) ou administrador. Usado nas rotas em que, fora da coordenação, o
	 * usuário só age sobre o que é dele; o curso da coordenação continua limitado pelo EscopoCursoGuard.
	 */
	async ehCoordenacaoOuAdmin(userId: string): Promise<boolean> {
		const grupos = await this.buscarGruposDoUsuario(userId).catch(() => [] as GrupoEntity[]);
		return grupos.some((g) => g.id === Permissoes.GRUPOS.ADMIN || g.id === Permissoes.GRUPOS.PROFESSOR_CCR);
	}

	/** Código do orientador principal do TCC (null se ainda não tiver). */
	async codigoOrientadorDoTcc(idTcc: number): Promise<string | null> {
		if (!Number.isInteger(idTcc)) return null;
		const orientacao = await this.orientacaoModel.findOne({ attributes: ["codigo_docente"], where: { id_tcc: idTcc, orientador: true } });
		return orientacao?.codigo_docente ?? null;
	}

	/** Docentes que aceitaram o convite de banca do TCC na fase (com resposta registrada). */
	async bancaAceitaDoTcc(idTcc: number, fase: number): Promise<string[]> {
		if (!Number.isInteger(idTcc) || !Number.isInteger(fase)) return [];
		const convites = await this.conviteModel.findAll({
			attributes: ["codigo_docente"],
			where: { id_tcc: idTcc, fase, orientacao: false, aceito: true, data_feedback: { [Op.ne]: null } },
		});
		return convites.map((c) => c.codigo_docente);
	}

	/** Indica se o usuário é o orientador principal do TCC (quem registra as notas da banca). */
	async orientadorPrincipalDoTcc(userId: string, idTcc: number): Promise<boolean> {
		if (!Number.isInteger(idTcc)) return false;
		const codigo = await this.codigoDocenteDoUsuario(userId);
		if (!codigo) return false;
		const orientacao = await this.orientacaoModel.findOne({
			attributes: ["id"],
			where: { id_tcc: idTcc, codigo_docente: codigo, orientador: true },
		});
		return orientacao !== null;
	}

	/** Indica se o usuário é docente membro da banca de alguma defesa do TCC (leitura do TCC na avaliação). */
	async docenteNaBancaDoTcc(userId: string, idTcc: number): Promise<boolean> {
		if (!Number.isInteger(idTcc)) return false;
		const docente = await this.docenteModel.findOne({ attributes: ["codigo"], where: { id_usuario: userId } });
		if (!docente) return false;
		const defesa = await this.defesaModel.findOne({
			attributes: ["id_tcc"],
			where: { id_tcc: idTcc, membro_banca: docente.codigo },
		});
		return defesa !== null;
	}

	/** Indica se o usuário é docente orientador ou coorientador do TCC (consulta da jornada pelo orientador). */
	async docenteVinculadoAoTcc(userId: string, idTcc: number): Promise<boolean> {
		if (!Number.isInteger(idTcc)) return false;
		const docente = await this.docenteModel.findOne({ attributes: ["codigo"], where: { id_usuario: userId } });
		if (!docente) return false;
		const orientacao = await this.orientacaoModel.findOne({
			attributes: ["id"],
			where: { id_tcc: idTcc, codigo_docente: docente.codigo },
		});
		return orientacao !== null;
	}
}
