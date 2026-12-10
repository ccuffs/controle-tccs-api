import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Sequelize } from "sequelize";
import { BancaCursoEntity, CursoEntity, DocenteEntity, OrientadorCursoEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import {
	ProvisionamentoUsuarioService,
	RespostaUsuario,
	respostaUsuario,
} from "../usuarios/provisionamento-usuario.service";
import { AtualizarDocenteDto } from "./dto/atualizar-docente.dto";
import { CriarDocenteDto } from "./dto/criar-docente.dto";
import { DocentesRepository } from "./docentes.repository";

export type ResultadoUsuarioDocente = RespostaUsuario;

@Injectable()
export class DocentesService {
	constructor(
		private readonly docentesRepository: DocentesRepository,
		private readonly permissoesService: PermissoesService,
		private readonly provisionamento: ProvisionamentoUsuarioService,
		@InjectConnection() private readonly sequelize: Sequelize,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
		@InjectModel(OrientadorCursoEntity)
		private readonly orientadorCursoModel: typeof OrientadorCursoEntity,
		@InjectModel(BancaCursoEntity)
		private readonly bancaCursoModel: typeof BancaCursoEntity,
		@InjectModel(CursoEntity)
		private readonly cursoModel: typeof CursoEntity,
	) {}

	obterTodosDocentes(): Promise<DocenteEntity[]> {
		return this.docentesRepository.obterTodosDocentes();
	}

	/**
	 * Cria o docente e, na mesma transação, os vínculos dos papéis escolhidos no curso
	 * (orientador e/ou banca) e o usuário com os grupos correspondentes. O ID UFFS vem do
	 * formulário, do e-mail @uffs.edu.br ou do LDAP; sem ele, o docente é cadastrado e a
	 * resposta traz o aviso. Docentes externos não recebem usuário.
	 */
	async criarDocente(dados: CriarDocenteDto): Promise<ResultadoUsuarioDocente> {
		const { papeis = [], id_curso: idCurso, id_usuario: idUsuario, ...dadosDocente } = dados;

		if (papeis.length > 0 && !idCurso) {
			throw new HttpException({ message: "Informe o curso para vincular o docente" }, 400);
		}
		if (papeis.length > 0 && dadosDocente.externo) {
			throw new HttpException({ message: "Docentes externos não podem ser vinculados ao curso" }, 422);
		}
		if (await this.docentesRepository.obterDocentePorCodigo(dadosDocente.codigo)) {
			throw new HttpException({ message: "Já existe um docente com este código" }, 400);
		}

		return this.sequelize.transaction(async (transaction) => {
			const docente = await this.docenteModel.create(dadosDocente as Partial<DocenteEntity>, { transaction });
			const grupos: number[] = [];

			if (papeis.includes("orientador")) {
				await this.orientadorCursoModel.create({ id_curso: idCurso, codigo_docente: docente.codigo }, { transaction });
				grupos.push(Permissoes.GRUPOS.ORIENTADOR);
			}
			if (papeis.includes("banca")) {
				await this.bancaCursoModel.create({ id_curso: idCurso, codigo_docente: docente.codigo }, { transaction });
				grupos.push(Permissoes.GRUPOS.BANCA);
			}

			if (docente.externo) {
				return { id_usuario: null };
			}

			const resultado = await this.provisionamento.garantirAcessoDocente(
				docente,
				grupos,
				idCurso,
				transaction,
				idUsuario,
			);
			return respostaUsuario(resultado);
		});
	}

	obterDocentePorUsuario(idUsuario: string): Promise<DocenteEntity | null> {
		return this.docentesRepository.obterDocentePorUsuario(idUsuario);
	}

	/**
	 * Cursos do docente como orientador ou banca (os mesmos da agenda completa de defesas): usados
	 * no link da agenda pública do perfil Orientador.
	 */
	async cursosDaAgenda(codigo: string): Promise<{ id: number; nome: string | null; codigo: number | null }[]> {
		const ids = await this.permissoesService.cursosDoDocente(codigo);
		if (ids.length === 0) return [];
		const cursos = await this.cursoModel.findAll({ attributes: ["id", "nome", "codigo"], where: { id: ids }, raw: true });
		return (cursos as unknown as { id: number; nome: string | null; codigo: number | null }[]).sort((a, b) =>
			String(a.nome ?? "").localeCompare(String(b.nome ?? ""), "pt", { sensitivity: "base" }),
		);
	}

	buscarExternosPorNome(nome: string): Promise<DocenteEntity[]> {
		return this.docentesRepository.buscarExternosPorNome(nome);
	}

	deletarDocente(codigo: string): Promise<boolean> {
		return this.docentesRepository.deletarDocente(codigo);
	}

	/** Porta de docentes-service.js `atualizaDocente`: docente editando os próprios dados
	 * só pode alterar sala/siape; caso contrário exige a permissão DOCENTE.EDITAR. */
	async atualizarDocente(
		idUsuarioAutenticado: string,
		formData: AtualizarDocenteDto,
	): Promise<ResultadoUsuarioDocente | null> {
		const docenteUsuario = await this.docentesRepository.obterDocentePorUsuario(idUsuarioAutenticado);

		if (docenteUsuario && docenteUsuario.codigo === formData.codigo) {
			const dadosPermitidos = { siape: formData.siape, sala: formData.sala };
			const sucesso = await this.docentesRepository.atualizarDocente(formData.codigo, dadosPermitidos);
			return sucesso ? { id_usuario: docenteUsuario.id_usuario } : null;
		}

		// Outro docente: coordenação ou administrador, com DOCENTE.EDITAR (a permissão sozinha
		// dependeria de `grupo_permissao`).
		const permissoesUsuario = await this.permissoesService.buscarPermissoesDoUsuario(idUsuarioAutenticado);
		const temPermissao =
			permissoesUsuario.some((permissao) => permissao.id === Permissoes.DOCENTE.EDITAR) &&
			(await this.permissoesService.ehCoordenacaoOuAdmin(idUsuarioAutenticado));

		if (!temPermissao) {
			throw new HttpException(
				{ message: "Permissão negada: você só pode editar seus próprios dados" },
				403,
			);
		}

		const { id_usuario: idUsuario, ...dados } = formData;
		const sucesso = await this.docentesRepository.atualizarDocente(formData.codigo, dados);
		if (!sucesso) return null;
		return this.completarUsuario(formData.codigo, idUsuario);
	}

	/**
	 * Completa o usuário do docente interno na edição: sem usuário, usa o ID informado ou
	 * tenta obtê-lo de novo (e-mail/LDAP), vinculando só se o LDAP o confirmar. Grupos dos
	 * papéis que já tem (orientador → ORIENTADOR, banca → BANCA) e os cursos desses vínculos.
	 */
	private async completarUsuario(codigo: string, idUsuario?: string): Promise<ResultadoUsuarioDocente> {
		return this.sequelize.transaction(async (transaction) => {
			const docente = await this.docenteModel.findByPk(codigo, { transaction });
			if (!docente || docente.externo) return { id_usuario: docente?.id_usuario ?? null };

			const [orientador, banca] = await Promise.all([
				this.orientadorCursoModel.findAll({ where: { codigo_docente: codigo }, transaction }),
				this.bancaCursoModel.findAll({ where: { codigo_docente: codigo }, transaction }),
			]);
			const grupos = [
				...(orientador.length ? [Permissoes.GRUPOS.ORIENTADOR] : []),
				...(banca.length ? [Permissoes.GRUPOS.BANCA] : []),
			];
			const cursos = [...orientador, ...banca].map((v) => v.id_curso);

			const resultado = await this.provisionamento.garantirAcessoDocente(
				docente,
				grupos,
				cursos,
				transaction,
				idUsuario,
			);
			return respostaUsuario(resultado);
		});
	}
}
