import { Injectable } from "@nestjs/common";
import { AnoSemestreService } from "../ano-semestre/ano-semestre.service";
import type { PrazoMarco } from "../common/pendencias-tcc";
import { hojeIso } from "../common/prazos-tcc";
import type { OfertaTccChave } from "./ofertas-tcc.repository";
import { PrazosEtapaRepository } from "./prazos-etapa.repository";

export interface ContextoPrazos {
	/** Hoje, AAAA-MM-DD, no fuso de Chapecó. */
	hoje: string;
	/** O TCC é do período letivo atual? */
	periodoAtual: (t: OfertaTccChave) => boolean;
	/** Prazos da oferta do TCC (vazio fora do período atual). */
	prazosDe: (t: OfertaTccChave) => PrazoMarco[];
}

const chave = (t: OfertaTccChave) => `${t.ano}|${t.semestre}|${t.id_curso}|${t.fase}`;

/** Prazos das ofertas de uma lista de TCCs, para calcular atrasos (calcularAtrasosTcc). */
@Injectable()
export class PrazosTccService {
	constructor(
		private readonly prazosEtapaRepository: PrazosEtapaRepository,
		private readonly anoSemestreService: AnoSemestreService,
	) {}

	async contexto(tccs: OfertaTccChave[]): Promise<ContextoPrazos> {
		const atual = await this.anoSemestreService.calcularAnoSemestreAtual();
		const periodoAtual = (t: OfertaTccChave) =>
			Number(t.ano) === atual.ano && Number(t.semestre) === atual.semestre;
		const ofertas = new Map<string, OfertaTccChave>();
		for (const t of tccs) {
			if (!periodoAtual(t)) continue;
			ofertas.set(chave(t), {
				ano: Number(t.ano),
				semestre: Number(t.semestre),
				id_curso: Number(t.id_curso),
				fase: Number(t.fase),
			});
		}
		const linhas = await this.prazosEtapaRepository.buscarDasOfertas([...ofertas.values()]);
		const porOferta = new Map<string, PrazoMarco[]>();
		for (const l of linhas) {
			const k = chave(l);
			porOferta.set(k, [...(porOferta.get(k) ?? []), { marco: l.marco, data_limite: l.data_limite }]);
		}
		return {
			hoje: hojeIso(),
			periodoAtual,
			prazosDe: (t) => (periodoAtual(t) ? (porOferta.get(chave(t)) ?? []) : []),
		};
	}
}
