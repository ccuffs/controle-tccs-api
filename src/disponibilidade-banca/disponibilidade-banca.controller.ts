import { Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { CriarDisponibilidadeDto } from "./dto/criar-disponibilidade.dto";
import { DisponibilidadeBancaService } from "./disponibilidade-banca.service";
import { FiltrosDisponibilidade } from "./disponibilidade-banca.repository";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Campos que o PUT de disponibilidade pode alterar (a linha só tem a chave e a auditoria). */
const CAMPOS_EDITAVEIS = ["ano", "semestre", "id_curso", "fase", "codigo_docente", "data_defesa", "hora_defesa"] as const;

/** Porta de src/resources/disponibilidade-banca-resource.js + src/services/disponibilidade-banca-service.js. */
@Controller("disponibilidade-banca")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class DisponibilidadeBancaController {
	constructor(
		private readonly disponibilidadeBancaService: DisponibilidadeBancaService,
		private readonly permissoesService: PermissoesService,
	) {}

	/**
	 * Fora da coordenação, cada docente só grava a própria disponibilidade: a dos demais
	 * orientadores e bancas do curso pode ser consultada (ver `garantirLeitura`), mas não alterada.
	 */
	private async garantirProprioDocente(usuario: UsuarioEntity, codigos: unknown[]) {
		const grupos = await this.permissoesService.buscarGruposDoUsuario(usuario.id as string);
		if (grupos.some((g) => g.id === Permissoes.GRUPOS.ADMIN || g.id === Permissoes.GRUPOS.PROFESSOR_CCR)) return;
		const meuCodigo = await this.permissoesService.codigoDocenteDoUsuario(usuario.id as string);
		if (!meuCodigo || codigos.some((c) => String(c ?? "") !== meuCodigo)) {
			throw new HttpException({ message: "Permissão negada: só é possível alterar a própria disponibilidade" }, 403);
		}
	}

	/**
	 * Leitura da disponibilidade de outro docente (ver `podeVerDisponibilidade`): sem isso, qualquer
	 * discente ou docente consultaria a grade de qualquer docente de qualquer curso.
	 */
	private async garantirLeitura(usuario: UsuarioEntity, codigo: unknown, idCurso: unknown) {
		const curso = idCurso === undefined || idCurso === null || idCurso === "" ? null : Number(idCurso);
		const permitido =
			typeof codigo === "string" && codigo !== ""
				? await this.permissoesService.podeVerDisponibilidade(usuario.id as string, codigo, curso)
				: await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string);
		if (!permitido) {
			throw new HttpException({ message: "Permissão negada: disponibilidade de outro docente" }, 403);
		}
	}

	@Get()
	@EscopoCurso({ consultaPorCurso: true, proprioDocente: ["query.codigo_docente"] })
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR, Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR_TODOS)
	async retornaTodasDisponibilidades(@Query() query: FiltrosDisponibilidade, @UsuarioAtual() usuario: UsuarioEntity) {
		// Fora da coordenação, a consulta precisa nomear o docente.
		await this.garantirLeitura(usuario, query.codigo_docente, query.id_curso);
		const disponibilidades = await this.disponibilidadeBancaService.obterTodasDisponibilidades(query);
		return { disponibilidades };
	}

	@Get(":ano/:semestre/:id_curso/:fase/:codigo_docente/:data_defesa/:hora_defesa")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR, Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR_TODOS)
	async retornaDisponibilidade(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("data_defesa") dataDefesa: string,
		@Param("hora_defesa") horaDefesa: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.garantirLeitura(usuario, codigoDocente, idCurso);
		const disponibilidade = await this.disponibilidadeBancaService.obterDisponibilidade(
			ano,
			semestre,
			idCurso,
			fase,
			codigoDocente,
			dataDefesa,
			horaDefesa,
		);
		return { disponibilidade };
	}

	@Get("docente/:codigo_docente/:ano/:semestre/:id_curso/:fase")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR, Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR_TODOS)
	async retornaDisponibilidadesPorDocenteEOferta(
		@Param("codigo_docente") codigoDocente: string,
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.garantirLeitura(usuario, codigoDocente, idCurso);
		const disponibilidades = await this.disponibilidadeBancaService.obterDisponibilidadesPorDocenteEOferta(
			codigoDocente,
			ano,
			semestre,
			idCurso,
			fase,
		);
		return { disponibilidades };
	}

	@Get("grade/:codigo_docente/:ano/:semestre/:id_curso/:fase")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR, Permissoes.DISPONIBILIDADE_BANCA.VISUALIZAR_TODOS)
	async retornaGradeDisponibilidade(
		@Param("codigo_docente") codigoDocente: string,
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.garantirLeitura(usuario, codigoDocente, idCurso);
		const grade = await this.disponibilidadeBancaService.obterGradeDisponibilidade(codigoDocente, ano, semestre, idCurso, fase);
		return { grade };
	}

	/** Criar disponibilidade: apenas professores da banca, orientadores, coordenadores e admins. */
	@Post()
	@EscopoCurso({ curso: ["body.id_curso"], proprioDocente: ["body.codigo_docente"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.CRIAR, Permissoes.DISPONIBILIDADE_BANCA.EDITAR)
	async criaDisponibilidade(@Body() dadosDisponibilidade: CriarDisponibilidadeDto, @UsuarioAtual() usuario: UsuarioEntity) {
		await this.garantirProprioDocente(usuario, [dadosDisponibilidade.codigo_docente]);
		try {
			const disponibilidade = await this.disponibilidadeBancaService.criarDisponibilidade(dadosDisponibilidade);
			return { disponibilidade };
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao criar disponibilidade" }, 500);
		}
	}

	@Post("upsert")
	@EscopoCurso({ curso: ["body.id_curso"], proprioDocente: ["body.codigo_docente"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.CRIAR, Permissoes.DISPONIBILIDADE_BANCA.EDITAR)
	async criaOuAtualizaDisponibilidade(@Body() dadosDisponibilidade: CriarDisponibilidadeDto, @UsuarioAtual() usuario: UsuarioEntity) {
		await this.garantirProprioDocente(usuario, [dadosDisponibilidade.codigo_docente]);
		try {
			const disponibilidade = await this.disponibilidadeBancaService.criaOuAtualizaDisponibilidade(dadosDisponibilidade);
			return { disponibilidade };
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao criar/atualizar disponibilidade" }, 500);
		}
	}

	@Post("sincronizar")
	@EscopoCurso({ curso: ["body.disponibilidades.*.id_curso"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.CRIAR, Permissoes.DISPONIBILIDADE_BANCA.EDITAR)
	async sincronizarDisponibilidades(@Body("disponibilidades") disponibilidades: unknown, @UsuarioAtual() usuario: UsuarioEntity) {
		if (Array.isArray(disponibilidades)) {
			await this.garantirProprioDocente(
				usuario,
				disponibilidades.map((d) => (d && typeof d === "object" ? (d as Record<string, unknown>).codigo_docente : undefined)),
			);
		}
		try {
			return await this.disponibilidadeBancaService.sincronizarDisponibilidades(
				disponibilidades as Parameters<DisponibilidadeBancaService["sincronizarDisponibilidades"]>[0],
			);
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao sincronizar disponibilidades" }, 500);
		}
	}

	@Put(":ano/:semestre/:id_curso/:fase/:codigo_docente/:data_defesa/:hora_defesa")
	@EscopoCurso({ curso: ["params.id_curso", "body.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.EDITAR)
	async atualizaDisponibilidade(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("data_defesa") dataDefesa: string,
		@Param("hora_defesa") horaDefesa: string,
		@Body() body: Record<string, unknown>,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		// O corpo só tem campos da chave: fora da coordenação, nenhum deles pode levar a linha para outro docente.
		await this.garantirProprioDocente(usuario, body.codigo_docente === undefined ? [codigoDocente] : [codigoDocente, body.codigo_docente]);
		try {
			// Só os campos da chave: o corpo cru ia direto para o update (createdBy, updatedBy, createdAt…).
			const dadosDisponibilidade = Object.fromEntries(
				CAMPOS_EDITAVEIS.filter((campo) => body[campo] !== undefined).map((campo) => [campo, body[campo]]),
			);
			if (Object.keys(dadosDisponibilidade).length === 0) {
				throw new HttpException({ message: "Nenhum campo para alterar" }, 400);
			}
			const atualizada = await this.disponibilidadeBancaService.atualizarDisponibilidade(
				ano,
				semestre,
				idCurso,
				fase,
				codigoDocente,
				dataDefesa,
				horaDefesa,
				dadosDisponibilidade,
			);

			if (!atualizada) {
				throw new HttpException({ message: "Disponibilidade não encontrada" }, 404);
			}

			return { message: "Disponibilidade atualizada com sucesso" };
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao atualizar disponibilidade" }, 500);
		}
	}

	@Delete(":ano/:semestre/:id_curso/:fase/:codigo_docente/:data_defesa/:hora_defesa")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DISPONIBILIDADE_BANCA.DELETAR)
	async deletaDisponibilidade(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("data_defesa") dataDefesa: string,
		@Param("hora_defesa") horaDefesa: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.garantirProprioDocente(usuario, [codigoDocente]);
		const deleted = await this.disponibilidadeBancaService.deletarDisponibilidade(
			ano,
			semestre,
			idCurso,
			fase,
			codigoDocente,
			dataDefesa,
			horaDefesa,
		);

		if (!deleted) {
			throw new HttpException({ message: "Disponibilidade não encontrada" }, 404);
		}

		return { message: "Disponibilidade deletada com sucesso" };
	}
}
