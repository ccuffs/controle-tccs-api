import { QueryTypes, Sequelize, Transaction } from "sequelize";
import { agoraParede } from "./prazos-tcc";

/**
 * Horários das bancas. A grade vai de 13:30 a 21:30, em intervalos de 30 minutos, e cada banca
 * dura 1 h: uma banca às 19:00 deixa outra começar às 18:00 ou às 20:00, mas não às 18:30 ou às 19:30.
 * Por isso, ao agendar, saem da disponibilidade do docente o horário da defesa e os vizinhos de ±30 min.
 */

/** Duração de uma banca: duas bancas do mesmo docente precisam começar com pelo menos esse intervalo. */
export const DURACAO_BANCA_MINUTOS = 60;

export interface HorariosAdjacentes {
	horaAnterior: string | null;
	horaPosterior: string | null;
	/** O horário está na grade das bancas (fora dela, não há disponibilidade a restaurar). */
	naGrade: boolean;
}

/** Porta dos horários auxiliares de src/services/defesa-service.js. */
function calcularHorarioAnterior(hora: string): string | null {
	const [horas, minutos] = hora.split(":").map(Number);
	let horaAnterior = horas;
	let minutoAnterior = minutos - 30;

	if (minutoAnterior < 0) {
		minutoAnterior = 30;
		horaAnterior -= 1;
	}

	if (horaAnterior < 13 || (horaAnterior === 13 && minutoAnterior < 30)) {
		return null;
	}

	return `${horaAnterior.toString().padStart(2, "0")}:${minutoAnterior.toString().padStart(2, "0")}:00`;
}

function calcularHorarioPosterior(hora: string): string | null {
	const [horas, minutos] = hora.split(":").map(Number);
	let proximaHora = horas;
	let proximoMinuto = minutos + 30;

	if (proximoMinuto >= 60) {
		proximoMinuto = 0;
		proximaHora += 1;
	}

	if (proximaHora > 21 || (proximaHora === 21 && proximoMinuto > 30)) {
		return null;
	}

	return `${proximaHora.toString().padStart(2, "0")}:${proximoMinuto.toString().padStart(2, "0")}:00`;
}

/** Horário da grade das bancas (13:30 a 21:30, minutos 00 ou 30). A coordenação e o orientador
 * podem marcar defesa fora dela (ex.: banca matutina), e esse horário não vira disponibilidade. */
function horarioNaGrade(hora: string): boolean {
	const [horas, minutos] = hora.split(":").map(Number);
	const total = horas * 60 + minutos;
	return (minutos === 0 || minutos === 30) && total >= 13 * 60 + 30 && total <= 21 * 60 + 30;
}

export function calcularHorarios(hora: string): HorariosAdjacentes {
	return { horaAnterior: calcularHorarioAnterior(hora), horaPosterior: calcularHorarioPosterior(hora), naGrade: horarioNaGrade(hora) };
}

/** Oferta a que pertence a disponibilidade (chave da tabela docente_disponibilidade_banca). */
export interface OfertaHorarios {
	ano: number;
	semestre: number;
	id_curso: number;
	fase: number;
}

const minutosDoDia = (hora: string) => {
	const [h, m] = hora.split(":").map(Number);
	return h * 60 + m;
};

/** Data ("AAAA-MM-DD") e hora ("HH:MM:SS") da defesa, gravada como hora de parede em UTC. */
const partesDefesa = (dataDefesa: Date) => {
	const iso = new Date(dataDefesa).toISOString();
	return { data: iso.slice(0, 10), hora: iso.slice(11, 19) };
};

/**
 * Tira da disponibilidade do docente o horário da defesa e os vizinhos de ±30 min.
 * Retorna quantos horários foram removidos.
 */
export async function retirarHorariosBanca(
	sequelize: Sequelize,
	oferta: OfertaHorarios,
	codigoDocente: string,
	dataDefesa: Date,
	t: Transaction,
): Promise<number> {
	const { data, hora } = partesDefesa(dataDefesa);
	const { horaAnterior, horaPosterior } = calcularHorarios(hora);
	const horas = [hora, horaAnterior, horaPosterior].filter((h): h is string => Boolean(h));
	const removidos = await sequelize.query<{ hora_defesa: string }>(
		`DELETE FROM public.docente_disponibilidade_banca
		  WHERE ano = :ano AND semestre = :semestre AND id_curso = :id_curso AND fase = :fase
		    AND codigo_docente = :codigoDocente AND data_defesa = :data AND hora_defesa IN (:horas)
		  RETURNING hora_defesa`,
		{ replacements: { ...oferta, codigoDocente, data, horas }, type: QueryTypes.SELECT, transaction: t },
	);
	return removidos.length;
}

/**
 * Devolve ao docente o horário da defesa e os vizinhos de ±30 min (retirados no agendamento),
 * sem horários passados, fora da grade ou a menos de 1 h de outra defesa agendada dele.
 * Chame depois de a defesa sair (ou mudar de data) no banco, na mesma transação: as defesas que
 * continuam marcadas para o docente seguram os horários delas. Retorna quantos horários foram inseridos.
 */
export async function restaurarHorariosBanca(
	sequelize: Sequelize,
	oferta: OfertaHorarios,
	codigoDocente: string,
	dataDefesa: Date,
	t: Transaction,
): Promise<number> {
	const { data, hora } = partesDefesa(dataDefesa);
	const { horaAnterior, horaPosterior, naGrade } = calcularHorarios(hora);
	if (!naGrade) return 0;

	const outras = await sequelize.query<{ data_defesa: Date }>(
		`SELECT DISTINCT data_defesa FROM public.defesa
		  WHERE membro_banca = :codigoDocente AND data_defesa IS NOT NULL
		    AND data_defesa >= :inicio AND data_defesa < :inicio::timestamptz + interval '1 day'`,
		{ replacements: { codigoDocente, inicio: `${data}T00:00:00Z` }, type: QueryTypes.SELECT, transaction: t },
	);
	const ocupados = outras.map((o) => minutosDoDia(partesDefesa(o.data_defesa).hora));
	const agora = agoraParede();

	let inseridos = 0;
	for (const h of [hora, horaAnterior, horaPosterior]) {
		if (!h) continue;
		if (`${data}T${h.slice(0, 5)}` <= agora) continue;
		if (ocupados.some((m) => Math.abs(m - minutosDoDia(h)) < DURACAO_BANCA_MINUTOS)) continue;
		const linhas = await sequelize.query<{ hora_defesa: string }>(
			`INSERT INTO public.docente_disponibilidade_banca
			   (ano, semestre, id_curso, fase, codigo_docente, data_defesa, hora_defesa, "createdAt", "updatedAt")
			 VALUES (:ano, :semestre, :id_curso, :fase, :codigoDocente, :data, :hora, now(), now())
			 ON CONFLICT DO NOTHING
			 RETURNING hora_defesa`,
			{ replacements: { ...oferta, codigoDocente, data, hora: h }, type: QueryTypes.SELECT, transaction: t },
		);
		inseridos += linhas.length;
	}
	return inseridos;
}
