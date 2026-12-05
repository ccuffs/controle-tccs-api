import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { QueryTypes } from "sequelize";
import { AnoSemestreEntity } from "../database/entities";

@Injectable()
export class AnoSemestreRepository {
	constructor(
		@InjectModel(AnoSemestreEntity)
		private readonly anoSemestreModel: typeof AnoSemestreEntity,
	) {}

	async obterTodosAnoSemestres(): Promise<AnoSemestreEntity[]> {
		return this.anoSemestreModel.findAll({
			order: [
				["ano", "ASC"],
				["semestre", "ASC"],
			],
		});
	}

	buscarPorChave(ano: number, semestre: number): Promise<AnoSemestreEntity | null> {
		return this.anoSemestreModel.findOne({ where: { ano, semestre } });
	}

	/** Períodos (fora o próprio) cujas datas cruzam o intervalo, comparando só as datas. */
	async buscarSobrepostos(
		ano: number,
		semestre: number,
		inicio: string,
		fim: string,
	): Promise<{ ano: number; semestre: number }[]> {
		return this.anoSemestreModel.sequelize!.query<{ ano: number; semestre: number }>(
			`SELECT ano, semestre FROM public.ano_semestre
			 WHERE NOT (ano = :ano AND semestre = :semestre)
			   AND inicio::date <= CAST(:fim AS date) AND fim::date >= CAST(:inicio AS date)
			 ORDER BY ano, semestre`,
			{ replacements: { ano, semestre, inicio, fim }, type: QueryTypes.SELECT },
		);
	}

	async criar(dados: { ano: number; semestre: number; inicio: string; fim: string }): Promise<void> {
		await this.anoSemestreModel.create(dados);
	}

	async atualizarDatas(ano: number, semestre: number, inicio: string, fim: string): Promise<number> {
		const [linhas] = await this.anoSemestreModel.update({ inicio, fim }, { where: { ano, semestre } });
		return linhas;
	}
}
