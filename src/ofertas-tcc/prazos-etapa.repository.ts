import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, WhereOptions } from "sequelize";
import { PrazoEtapaTccEntity } from "../database/entities";
import type { OfertaTccChave } from "./ofertas-tcc.repository";

export interface FiltrosPrazos {
	ano?: number;
	semestre?: number;
	id_curso?: number;
	fase?: number;
}

@Injectable()
export class PrazosEtapaRepository {
	constructor(
		@InjectModel(PrazoEtapaTccEntity)
		private readonly prazoModel: typeof PrazoEtapaTccEntity,
	) {}

	buscar(filtros: FiltrosPrazos): Promise<PrazoEtapaTccEntity[]> {
		const where: Record<string, number> = {};
		for (const campo of ["ano", "semestre", "id_curso", "fase"] as const) {
			if (filtros[campo] !== undefined) where[campo] = filtros[campo] as number;
		}
		return this.prazoModel.findAll({
			where,
			attributes: ["ano", "semestre", "id_curso", "fase", "marco", "data_limite"],
			order: [
				["ano", "DESC"],
				["semestre", "DESC"],
				["id_curso", "ASC"],
				["fase", "ASC"],
				["data_limite", "ASC"],
			],
		});
	}

	/** Prazos de várias ofertas de uma vez. */
	buscarDasOfertas(chaves: OfertaTccChave[]): Promise<PrazoEtapaTccEntity[]> {
		if (chaves.length === 0) return Promise.resolve([]);
		return this.prazoModel.findAll({
			where: { [Op.or]: chaves.map((c) => ({ ...c })) },
			attributes: ["ano", "semestre", "id_curso", "fase", "marco", "data_limite"],
			raw: true,
		});
	}

	/** Troca todos os prazos da oferta pelos informados, numa transação. */
	async substituir(chave: OfertaTccChave, prazos: { marco: string; data_limite: string }[]): Promise<void> {
		await this.prazoModel.sequelize!.transaction(async (transaction) => {
			await this.prazoModel.destroy({ where: chave as unknown as WhereOptions, transaction });
			if (prazos.length > 0) {
				await this.prazoModel.bulkCreate(
					prazos.map((p) => ({ ...chave, marco: p.marco, data_limite: p.data_limite })),
					{ transaction },
				);
			}
		});
	}
}
