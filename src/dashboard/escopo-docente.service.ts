import { HttpException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { DocenteEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { FiltrosDashboardDto } from "./dto/filtros-dashboard.dto";

/**
 * Restringe os filtros do dashboard ao docente logado quando o usuário não é
 * coordenação (ADMIN ou PROFESSOR_CCR): orientadores, professores e membros de
 * banca só enxergam os próprios dados, qualquer que seja o `codigo_docente` enviado.
 */
@Injectable()
export class EscopoDocenteService {
	constructor(
		private readonly permissoesService: PermissoesService,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
	) {}

	async aplicar(idUsuario: string, filtros: FiltrosDashboardDto): Promise<FiltrosDashboardDto> {
		const grupos = await this.permissoesService.buscarGruposDoUsuario(idUsuario);
		const coordenacao = grupos.some(
			(g) => g.id === Permissoes.GRUPOS.ADMIN || g.id === Permissoes.GRUPOS.PROFESSOR_CCR,
		);
		if (coordenacao) return filtros;

		const docente = await this.docenteModel.findOne({ attributes: ["codigo"], where: { id_usuario: idUsuario } });
		if (!docente) {
			throw new HttpException({ message: "Usuário não está vinculado a um docente" }, 403);
		}
		return { ...filtros, codigo_docente: docente.codigo };
	}

	/**
	 * Agenda completa de defesas (somente leitura): a coordenação vê o que já via; o orientador
	 * (ORIENTADOR ou PROFESSOR) vê as defesas dos cursos em que orienta ou compõe banca, com
	 * `codigo_docente` só para marcar a própria participação. Quem só participa de bancas não tem acesso.
	 */
	/**
	 * Agenda de defesas do discente: cursos em que ele tem TCC (ou vínculo) e a matrícula, para
	 * marcar a própria defesa. Com `id_curso` de outro curso, nega.
	 */
	async cursosDoDiscente(idUsuario: string, idCurso?: string): Promise<{ cursos: number[]; matricula: string }> {
		const matricula = await this.permissoesService.buscarMatriculaDoUsuario(idUsuario);
		if (!matricula) {
			throw new HttpException({ message: "Usuário não está vinculado a um discente" }, 403);
		}
		const cursos = await this.permissoesService.cursosDoDiscente(matricula);
		if (idCurso && !cursos.includes(Number(idCurso))) {
			throw new HttpException({ message: "Permissão negada: recurso de outro curso" }, 403);
		}
		return { cursos: idCurso ? [Number(idCurso)] : cursos, matricula: String(matricula) };
	}

	async aplicarAgendaGeral(
		idUsuario: string,
		filtros: FiltrosDashboardDto,
	): Promise<{ filtros: FiltrosDashboardDto; cursos?: number[] }> {
		const grupos = await this.permissoesService.buscarGruposDoUsuario(idUsuario);
		const tem = (...ids: number[]) => grupos.some((g) => ids.includes(g.id));
		if (tem(Permissoes.GRUPOS.ADMIN, Permissoes.GRUPOS.PROFESSOR_CCR)) return { filtros };
		if (!tem(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR)) {
			throw new HttpException({ message: "Permissão negada: agenda disponível para orientadores" }, 403);
		}

		const docente = await this.docenteModel.findOne({ attributes: ["codigo"], where: { id_usuario: idUsuario } });
		if (!docente) {
			throw new HttpException({ message: "Usuário não está vinculado a um docente" }, 403);
		}
		const cursos = await this.permissoesService.cursosDoDocente(docente.codigo);
		if (filtros.id_curso && !cursos.includes(Number(filtros.id_curso))) {
			throw new HttpException({ message: "Permissão negada: recurso de outro curso" }, 403);
		}
		return { filtros: { ...filtros, codigo_docente: docente.codigo }, cursos };
	}
}
