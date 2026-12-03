import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Param, Post, Put, UseGuards } from "@nestjs/common";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { AnoSemestreService } from "./ano-semestre.service";
import { AtualizarPeriodoLetivoDto, CriarPeriodoLetivoDto } from "./dto/periodo-letivo.dto";

/** Porta de src/resources/ano-semestre-resource.js, mais criar e editar o período letivo. */
@Controller("ano-semestre")
@UseGuards(JwtAuthGuard)
export class AnoSemestreController {
	constructor(private readonly anoSemestreService: AnoSemestreService) {}

	@Get("atual")
	async obterAnoSemestreAtual() {
		return this.anoSemestreService.calcularAnoSemestreAtual();
	}

	@Get()
	async listarTodosAnoSemestres() {
		return this.anoSemestreService.listarTodosAnoSemestres();
	}

	/**
	 * Só o administrador: o período letivo vale para todos os cursos, e a coordenação de um curso
	 * mudaria as datas dos demais. Sem DELETE: a remoção apagaria ofertas e TCCs do período.
	 */
	@Post()
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ADMIN)
	async criarPeriodo(@Body() dados: CriarPeriodoLetivoDto) {
		await this.anoSemestreService.criarPeriodo(dados);
		return { message: "Período letivo criado com sucesso" };
	}

	@Put(":ano/:semestre")
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ADMIN)
	async atualizarPeriodo(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Body() dados: AtualizarPeriodoLetivoDto,
	) {
		if (!/^\d{4}$/.test(ano) || !/^[12]$/.test(semestre)) {
			throw new HttpException({ message: "Dados inválidos: ano/semestre." }, 400);
		}
		await this.anoSemestreService.atualizarDatas(Number(ano), Number(semestre), dados.inicio, dados.fim);
		return { message: "Período letivo atualizado com sucesso" };
	}
}
