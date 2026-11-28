import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, Sequelize } from "sequelize";
import { BancaCursoEntity, CursoEntity, DocenteEntity, UsuarioEntity, UsuarioGrupoEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { avisoSemUsuario, ProvisionamentoUsuarioService } from "../usuarios/provisionamento-usuario.service";
import { BancaCursoRepository } from "./banca-curso.repository";
import { CriarBancaCursoDto } from "./dto/criar-banca-curso.dto";

@Injectable()
export class BancaCursoService {
	constructor(
		private readonly bancaCursoRepository: BancaCursoRepository,
		private readonly provisionamento: ProvisionamentoUsuarioService,
		@InjectConnection() private readonly sequelize: Sequelize,
		@InjectModel(BancaCursoEntity)
		private readonly bancaCursoModel: typeof BancaCursoEntity,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
		@InjectModel(UsuarioEntity)
		private readonly usuarioModel: typeof UsuarioEntity,
		@InjectModel(UsuarioGrupoEntity)
		private readonly usuarioGrupoModel: typeof UsuarioGrupoEntity,
	) {}

	obterDocentesBancaPorCurso(id: number): Promise<BancaCursoEntity[]> {
		return this.bancaCursoRepository.obterDocentesBancaPorCurso(id);
	}

	obterCursosPorDocenteBanca(codigo: string): Promise<BancaCursoEntity[]> {
		return this.bancaCursoRepository.obterCursosPorDocenteBanca(codigo);
	}

	verificarDocenteBanca(idCurso: number, codigoDocente: string): Promise<boolean> {
		return this.bancaCursoRepository.verificarDocenteBanca(idCurso, codigoDocente);
	}

	/**
	 * Vincula o docente como banca do curso e, na mesma transação, garante o usuário dele
	 * com o grupo BANCA e o curso. Sem ID UFFS (LDAP indisponível etc.), o vínculo é feito
	 * e a resposta traz o aviso.
	 */
	async criarVinculo(dados: CriarBancaCursoDto): Promise<{ id_usuario: string | null; aviso?: string }> {
		return this.sequelize.transaction(async (transaction) => {
			const docente = await this.docenteModel.findByPk(dados.codigo_docente, { transaction });
			if (!docente) {
				throw new NotFoundException({ message: "Docente não encontrado" });
			}
			if (docente.externo) {
				throw new UnprocessableEntityException({ message: "Docentes externos não podem ser vinculados como banca do curso" });
			}

			await this.bancaCursoModel.findOrCreate({
				where: { id_curso: dados.id_curso, codigo_docente: docente.codigo },
				defaults: { id_curso: dados.id_curso, codigo_docente: docente.codigo },
				transaction,
			});

			const resultado = await this.provisionamento.garantirAcessoDocente(
				docente,
				[Permissoes.GRUPOS.BANCA],
				dados.id_curso,
				transaction,
			);
			return { id_usuario: resultado.id, aviso: resultado.id ? undefined : avisoSemUsuario(resultado.motivo) };
		});
	}

	/**
	 * Remove o vínculo de banca. Com `removerGrupo`, tira também o grupo BANCA do usuário —
	 * recusado (nada é removido) enquanto o docente for banca em outro curso.
	 */
	async removerVinculo(idCurso: number, codigoDocente: string, removerGrupo = false): Promise<boolean> {
		return this.sequelize.transaction(async (transaction) => {
			const docente = removerGrupo ? await this.docenteModel.findByPk(codigoDocente, { transaction }) : null;

			if (docente) {
				const outros = await this.bancaCursoModel.findAll({
					where: { codigo_docente: codigoDocente, id_curso: { [Op.ne]: idCurso } },
					include: [{ model: CursoEntity, as: "curso", attributes: ["id", "nome"] }],
					transaction,
				});
				if (outros.length > 0) {
					const cursos = outros.map((o) => o.curso?.nome ?? `curso ${o.id_curso}`).join(", ");
					throw new ConflictException({
						message: `${docente.nome ?? docente.codigo} ainda é banca em ${cursos}. O grupo de banca só pode ser removido junto com o último vínculo.`,
					});
				}
			}

			const removidos = await this.bancaCursoModel.destroy({
				where: { id_curso: idCurso, codigo_docente: codigoDocente },
				transaction,
			});

			const idUsuario = docente?.id_usuario ?? null;
			if (removidos > 0 && idUsuario) {
				await this.usuarioGrupoModel.destroy({
					where: { id_usuario: idUsuario, id_grupo: Permissoes.GRUPOS.BANCA },
					transaction,
				});
			}
			return removidos > 0;
		});
	}
}
