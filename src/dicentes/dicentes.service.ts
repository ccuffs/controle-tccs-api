import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { QueryTypes, Sequelize, Transaction } from "sequelize";
import { DicenteEntity, OrientacaoEntity, TrabalhoConclusaoEntity } from "../database/entities";
import { OrientacoesRepository } from "../orientacoes/orientacoes.repository";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AtualizarDicenteDto } from "./dto/atualizar-dicente.dto";
import { CriarDicenteDto } from "./dto/criar-dicente.dto";
import { CriarOrientacaoDicenteDto } from "./dto/criar-orientacao-dicente.dto";
import { DicentesRepository, FiltrosTcc } from "./dicentes.repository";
import { DicenteExtraidoPdf, PdfDicentesService, ResultadoLeituraPdf } from "./pdf-dicentes.service";
import {
	ProvisionamentoUsuarioService,
	RespostaUsuario,
	respostaUsuario,
} from "../usuarios/provisionamento-usuario.service";

/** Situação do usuário e, no cadastro, o nome como foi gravado (grafia de nome próprio). */
export type ResultadoUsuarioDicente = RespostaUsuario & { nome?: string };

export interface OrientacaoDataPdf {
	ano: number;
	semestre: number;
	fase: number;
	id_curso: number;
	codigo_docente?: string;
	orientador?: boolean;
}

export interface ResultadoInsercaoDetalhe {
	matricula: number;
	nome: string;
	status: string;
	erro?: string;
}

export interface ResultadoInsercao {
	sucessos: number;
	erros: number;
	detalhes: ResultadoInsercaoDetalhe[];
}

@Injectable()
export class DicentesService {
	constructor(
		private readonly dicentesRepository: DicentesRepository,
		private readonly permissoesService: PermissoesService,
		private readonly pdfDicentesService: PdfDicentesService,
		private readonly provisionamento: ProvisionamentoUsuarioService,
		private readonly orientacoesRepository: OrientacoesRepository,
		@InjectConnection() private readonly sequelize: Sequelize,
		@InjectModel(DicenteEntity)
		private readonly dicenteModel: typeof DicenteEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly trabalhoConclusaoModel: typeof TrabalhoConclusaoEntity,
		@InjectModel(OrientacaoEntity)
		private readonly orientacaoModel: typeof OrientacaoEntity,
	) {}

	obterTodosDicentes(filtros: FiltrosTcc): Promise<DicenteEntity[]> {
		const { ano, semestre, fase, id_curso, etapa, desde_ano } = filtros;
		if (ano || semestre || fase || id_curso || etapa || desde_ano) {
			return this.dicentesRepository.obterDicentesComFiltrosTcc(filtros);
		}
		return this.dicentesRepository.obterTodosDicentes();
	}

	obterDicentePorMatricula(matricula: string): Promise<DicenteEntity | null> {
		return this.dicentesRepository.obterDicentePorMatricula(matricula);
	}

	obterDicentePorUsuario(idUsuario: string): Promise<DicenteEntity | null> {
		return this.dicentesRepository.obterDicentePorUsuario(idUsuario);
	}

	/** Cria o discente e, na mesma transação, o usuário (grupo ESTUDANTE) com o ID UFFS
	 * informado, do e-mail institucional ou do LDAP. Sem ID, cadastra mesmo assim. */
	async criarDicente(dados: CriarDicenteDto): Promise<ResultadoUsuarioDicente> {
		const dicenteExiste = await this.dicentesRepository.verificarDicenteExiste(dados.matricula);

		if (dicenteExiste) {
			throw new HttpException({ message: "Já existe um dicente com esta matrícula" }, 400);
		}

		const { dicente, resultado } = await this.sequelize.transaction(async (transaction) => {
			const dicente = await this.dicenteModel.create(
				{ matricula: dados.matricula, nome: dados.nome, email: dados.email } as Partial<DicenteEntity>,
				{ transaction },
			);
			const resultado = await this.provisionamento.garantirAcessoDiscente(
				dicente,
				Permissoes.GRUPOS.ESTUDANTE,
				dados.id_curso,
				transaction,
				dados.id_usuario,
			);
			return { dicente, resultado };
		});
		return { ...respostaUsuario(resultado), nome: dicente.nome };
	}

	/**
	 * Completa o usuário na edição: sem usuário, usa o ID informado ou tenta obtê-lo de novo
	 * (e-mail/LDAP), vinculando só se o LDAP o confirmar; com usuário, só garante grupo e curso.
	 */
	private async completarUsuario(matricula: string, idUsuario?: string, idCurso?: number): Promise<ResultadoUsuarioDicente> {
		const resultado = await this.sequelize.transaction(async (transaction) => {
			const dicente = await this.dicenteModel.findByPk(matricula, { transaction });
			if (!dicente) return null;
			return this.provisionamento.garantirAcessoDiscente(
				dicente,
				Permissoes.GRUPOS.ESTUDANTE,
				idCurso,
				transaction,
				idUsuario,
			);
		});
		return resultado ? respostaUsuario(resultado) : { id_usuario: null };
	}

	/** Vincula o usuário na importação por PDF sem nunca bloquear a importação (savepoint). */
	private async vincularUsuarioImportacao(
		dicente: DicenteEntity,
		idCurso: number,
		transaction: Transaction,
	): Promise<string | null> {
		try {
			const resultado = await this.sequelize.transaction({ transaction }, (t) =>
				this.provisionamento.garantirAcessoDiscente(dicente, Permissoes.GRUPOS.ESTUDANTE, idCurso, t),
			);
			return resultado.id;
		} catch {
			return null;
		}
	}

	/** Porta de `atualizaDicente`: dicente editando os próprios dados só pode alterar o email. */
	async atualizarDicente(
		idUsuarioAutenticado: string,
		matriculaParam: string | undefined,
		formData: AtualizarDicenteDto,
	): Promise<ResultadoUsuarioDicente | void> {
		const matricula = matriculaParam || formData.matricula;
		if (!matricula) {
			throw new HttpException({ message: "Dicente não encontrado" }, 404);
		}

		const dicenteUsuario = await this.dicentesRepository.obterDicentePorUsuario(idUsuarioAutenticado);

		if (dicenteUsuario && String(dicenteUsuario.matricula) === String(parseInt(matricula, 10))) {
			const dadosPermitidos = { email: formData.email };
			const sucesso = await this.dicentesRepository.atualizarDicente(matricula, dadosPermitidos);

			if (!sucesso) {
				throw new HttpException({ message: "Dicente não encontrado" }, 404);
			}
			return;
		}

		// Dados de outro discente: só a coordenação (no próprio curso, pelo EscopoCursoGuard) e o
		// administrador. DICENTE.EDITAR não basta: o grupo estudante também a tem.
		const temPermissao = await this.permissoesService.ehCoordenacaoOuAdmin(idUsuarioAutenticado);

		if (!temPermissao) {
			throw new HttpException(
				{ message: "Permissão negada: você só pode editar seus próprios dados" },
				403,
			);
		}

		const { id_usuario: idUsuario, id_curso: idCurso, ...dados } = formData;
		const sucesso = await this.dicentesRepository.atualizarDicente(matricula, dados);
		if (!sucesso) {
			throw new HttpException({ message: "Dicente não encontrado" }, 404);
		}
		return this.completarUsuario(matricula, idUsuario, idCurso);
	}

	async deletarDicente(matricula: string): Promise<boolean> {
		// Os TCCs referenciam o discente: em vez do erro do banco, explica por que não remove.
		const tccs = await this.dicentesRepository.contarTrabalhosDoDicente(matricula);
		if (tccs > 0) {
			throw new HttpException(
				{ message: `Não é possível remover: o discente tem ${tccs} ${tccs === 1 ? "TCC cadastrado" : "TCCs cadastrados"}.` },
				409,
			);
		}
		return this.sequelize.transaction(async (transaction) => {
			const dicente = await this.dicenteModel.findByPk(matricula, { transaction });
			if (!dicente) return false;
			const idUsuario = dicente.id_usuario;
			await dicente.destroy({ transaction });
			if (idUsuario) await this.removerUsuarioSoDeDiscente(idUsuario, transaction);
			return true;
		});
	}

	/**
	 * Remove o usuário do discente apagado quando ele não tem outro papel: só o grupo ESTUDANTE,
	 * sem cadastro de docente e sem outro discente ligado a ele. Leva junto grupos e cursos.
	 */
	private async removerUsuarioSoDeDiscente(idUsuario: string, transaction: Transaction): Promise<void> {
		const consultar = <T extends object>(sql: string) =>
			this.sequelize.query<T>(sql, { replacements: { id: idUsuario }, transaction, type: QueryTypes.SELECT });
		const grupos = await consultar<{ id_grupo: number }>("SELECT id_grupo FROM public.usuario_grupo WHERE id_usuario = :id");
		if (grupos.some((g) => Number(g.id_grupo) !== Permissoes.GRUPOS.ESTUDANTE)) return;
		const outros = await consultar<{ n: number }>(
			"SELECT (SELECT count(*) FROM public.docente WHERE id_usuario = :id) + (SELECT count(*) FROM public.dicente WHERE id_usuario = :id) AS n",
		);
		if (Number(outros[0]?.n ?? 0) > 0) return;
		for (const tabela of ["usuario_grupo", "usuario_curso"]) {
			await this.sequelize.query(`DELETE FROM public.${tabela} WHERE id_usuario = :id`, { replacements: { id: idUsuario }, transaction });
		}
		await this.sequelize.query("DELETE FROM public.usuario WHERE id = :id", { replacements: { id: idUsuario }, transaction });
	}

	/**
	 * Cria o TCC do período/fase e a orientação de um discente já cadastrado, reaproveitando
	 * a regra da importação por PDF (TCC II reaproveita o TCC I; orientador principal).
	 */
	async criarOrientacao(matricula: string, dados: CriarOrientacaoDicenteDto): Promise<ResultadoInsercaoDetalhe> {
		const dicente = await this.dicenteModel.findByPk(matricula);
		if (!dicente) {
			throw new HttpException({ message: "Dicente não encontrado" }, 404);
		}
		const resultado = await this.inserirMultiplosDicentesComOrientacao(
			[{ matricula: Number(dicente.matricula), nome: dicente.nome, email: dicente.email }],
			{ ...dados, orientador: true },
		);
		const detalhe = resultado.detalhes[resultado.detalhes.length - 1];
		if (resultado.erros > 0) {
			throw new HttpException({ message: `Não foi possível criar a orientação: ${detalhe?.erro ?? "erro desconhecido"}` }, 400);
		}
		return detalhe;
	}

	processarPDFDicentes(caminhoArquivo: string): Promise<ResultadoLeituraPdf> {
		return this.pdfDicentesService.processarPDFDicentes(caminhoArquivo);
	}

	/** Porta fiel de `inserirMultiplosDicentesComOrientacao` (dicente-service.js): uma
	 * transação por dicente, cria dicente (com lookup LDAP)/TCC/orientação se necessário. */
	async inserirMultiplosDicentesComOrientacao(
		dicentes: DicenteExtraidoPdf[],
		orientacaoData: OrientacaoDataPdf,
	): Promise<ResultadoInsercao> {
		const resultados: ResultadoInsercao = { sucessos: 0, erros: 0, detalhes: [] };

		for (const dicenteData of dicentes) {
			const transaction = await this.sequelize.transaction();
			try {
				const dicenteExistente = await this.dicenteModel.findByPk(String(dicenteData.matricula), {
					transaction,
				});

				if (!dicenteExistente) {
					const novoDicente = await this.dicenteModel.create({ ...dicenteData } as unknown as Partial<DicenteEntity>, {
						transaction,
					});
					const idUsuario = await this.vincularUsuarioImportacao(novoDicente, orientacaoData.id_curso, transaction);
					resultados.detalhes.push({
						matricula: dicenteData.matricula,
						nome: dicenteData.nome,
						status: idUsuario ? "dicente_inserido_com_usuario" : "dicente_inserido",
					});
				} else {
					if (!dicenteExistente.get("id_usuario")) {
						await this.vincularUsuarioImportacao(dicenteExistente, orientacaoData.id_curso, transaction);
					}

					resultados.detalhes.push({
						matricula: dicenteData.matricula,
						nome: dicenteData.nome,
						status: "dicente_ja_existe",
					});
				}

				const tccExistente = await this.trabalhoConclusaoModel.findOne({
					where: {
						ano: orientacaoData.ano,
						semestre: orientacaoData.semestre,
						id_curso: orientacaoData.id_curso,
						fase: orientacaoData.fase,
						matricula: dicenteData.matricula,
					},
					transaction,
				});

				let tccId: number;
				const detalheExistente = resultados.detalhes.find((d) => d.matricula === dicenteData.matricula)!;
				const marcarStatusTccCriado = () => {
					if (
						detalheExistente.status === "dicente_inserido" ||
						detalheExistente.status === "dicente_inserido_com_usuario"
					) {
						detalheExistente.status = detalheExistente.status.includes("com_usuario")
							? "dicente_e_tcc_inseridos_com_usuario"
							: "dicente_e_tcc_inseridos";
					} else {
						detalheExistente.status = "tcc_inserido";
					}
				};
				const criarNovoTcc = async () => {
					const novoTcc = await this.trabalhoConclusaoModel.create(
						{
							ano: orientacaoData.ano,
							semestre: orientacaoData.semestre,
							id_curso: orientacaoData.id_curso,
							fase: orientacaoData.fase,
							matricula: String(dicenteData.matricula),
							tema: null,
							titulo: null,
							resumo: null,
							etapa: 0,
						} as unknown as Partial<TrabalhoConclusaoEntity>,
						{ transaction },
					);
					marcarStatusTccCriado();
					return novoTcc.id;
				};

			if (!tccExistente) {
				// TCC fase 2: atualiza o próprio registro de fase 1 para fase 2 (mesmo
				// id), em vez de criar um registro separado. Mantém o mesmo padrão do
				// avanço de fase feito pelo dicente (PUT em /trabalho-conclusao/:id),
				// preservando orientação/convites/defesas já vinculados ao id_tcc.
				if (Number(orientacaoData.fase) === 2) {
					// Busca o TCC de fase 1 mais recente com projeto aprovado (para definir etapa inicial)
					const tccFase1Aprovado = await this.trabalhoConclusaoModel.findOne({
						where: {
							matricula: dicenteData.matricula,
							id_curso: orientacaoData.id_curso,
							fase: 1,
							aprovado_projeto: true,
							aprovado_tcc: false,
						},
						order: [["id", "DESC"]],
						transaction,
					});

					// Busca o TCC de fase 1 mais recente para atualizar (com ou sem aprovação)
					const tccFase1 = tccFase1Aprovado ?? await this.trabalhoConclusaoModel.findOne({
						where: {
							matricula: dicenteData.matricula,
							id_curso: orientacaoData.id_curso,
							fase: 1,
						},
						order: [["id", "DESC"]],
						transaction,
					});

					if (tccFase1) {
						// Atualiza o registro de fase 1 para fase 2, mantendo o mesmo id
						await tccFase1.update(
							{
								ano: orientacaoData.ano,
								semestre: orientacaoData.semestre,
								id_curso: orientacaoData.id_curso,
								fase: 2,
								etapa: tccFase1Aprovado ? 7 : 0,
							} as unknown as Partial<TrabalhoConclusaoEntity>,
							{ transaction },
						);
						tccId = tccFase1.id;

						if (
							detalheExistente.status === "dicente_inserido" ||
							detalheExistente.status === "dicente_inserido_com_usuario"
						) {
							detalheExistente.status = detalheExistente.status.includes("com_usuario")
								? "dicente_inserido_tcc_atualizado_fase2_com_usuario"
								: "dicente_inserido_tcc_atualizado_fase2";
						} else {
							detalheExistente.status = "tcc_atualizado_fase2";
						}

						// A orientação da fase 1 já permanece vinculada ao mesmo id_tcc,
						// então não é preciso copiá-la para um novo registro.
					} else {
						tccId = await criarNovoTcc();
					}
				} else {
					tccId = await criarNovoTcc();
				}
				} else {
					tccId = tccExistente.id;

					if (detalheExistente.status === "dicente_inserido" || detalheExistente.status === "dicente_inserido_com_usuario") {
						detalheExistente.status = detalheExistente.status.includes("com_usuario")
							? "dicente_inserido_tcc_ja_existe_com_usuario"
							: "dicente_inserido_tcc_ja_existe";
					} else {
						detalheExistente.status = "tcc_ja_existe";
					}
				}

				if (orientacaoData.codigo_docente) {
					const orientacaoExistente = await this.orientacaoModel.findOne({
						where: { codigo_docente: orientacaoData.codigo_docente, id_tcc: tccId },
						transaction,
					});

					if (!orientacaoExistente) {
						const orientadorPrincipalExistente = await this.orientacaoModel.findOne({
							where: { id_tcc: tccId, orientador: true },
							transaction,
						});

						const isOrientadorPrincipal = orientacaoData.orientador || !orientadorPrincipalExistente;

						await this.orientacaoModel.create(
							{
								codigo_docente: orientacaoData.codigo_docente,
								id_tcc: tccId,
								orientador: isOrientadorPrincipal,
							} as Partial<OrientacaoEntity>,
							{ transaction },
						);
						// Orientador principal: convite de orientação já aceito, para a jornada do
						// discente seguir como num aceite normal (sem travar em "Aguardar aceite").
						if (isOrientadorPrincipal) {
							await this.orientacoesRepository.registrarOrientadorNosConvites(
								tccId,
								orientacaoData.codigo_docente,
								transaction,
							);
						}

						if (detalheExistente.status.includes("tcc_inserido")) {
							detalheExistente.status = detalheExistente.status.replace(
								"tcc_inserido",
								"tcc_e_orientacao_inseridos",
							);
						} else if (detalheExistente.status.includes("tcc_ja_existe")) {
							detalheExistente.status = detalheExistente.status.replace(
								"tcc_ja_existe",
								"tcc_existe_orientacao_inserida",
							);
						} else {
							detalheExistente.status += "_orientacao_inserida";
						}
					} else if (!detalheExistente.status.includes("orientacao_ja_existe")) {
						detalheExistente.status += "_orientacao_ja_existe";
					}
				}

				await transaction.commit();
				resultados.sucessos++;
			} catch (error) {
				await transaction.rollback();
				resultados.erros++;
				resultados.detalhes.push({
					matricula: dicenteData.matricula,
					nome: dicenteData.nome,
					status: "erro",
					erro: (error as Error).message,
				});
			}
		}

		return resultados;
	}
}
