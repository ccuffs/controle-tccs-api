import { BadRequestException, PipeTransform } from "@nestjs/common";

/** Fase do TCC na rota (`:fase`): 1 (TCC I) ou 2 (TCC II); qualquer outro valor responde 400 (SEG-12). */
export class FasePipe implements PipeTransform<string, number> {
	transform(valor: string): number {
		const fase = Number(valor);
		if (fase !== 1 && fase !== 2) {
			throw new BadRequestException({ message: "Parâmetros inválidos: fase deve ser 1 ou 2." });
		}
		return fase;
	}
}
