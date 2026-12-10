import { HttpException } from "@nestjs/common";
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

/** Defesa (linha do membro) que guarda os horários retirados: chave de public.defesa. */
export interface ChaveDefesa {
	idTcc: number;
	fase: number;
}

/** Lê `horarios_retirados` ("HH:MM:SS"[]), venha como array ou como literal do Postgres ("{17:30:00,18:00:00}"). */
export function lerHorariosRetirados(valor: unknown): string[] | null {
	if (valor === null || valor === undefined) return null;
	const lista = Array.isArray(valor)
		? valor
		: String(valor)
				.replace(/^\{|\}$/g, "")
				.split(",")
				.filter(Boolean);
	return lista.map((h) => {
		const texto = String(h).trim().replace(/"/g, "");
		return texto.length === 5 ? `${texto}:00` : texto.slice(0, 8);
	});
}

/** Acrescenta horários à lista da defesa do membro, sem repetir. NULL (defesa antiga) vira a hora da defesa + os novos. */
async function acrescentarHorariosRetirados(
	sequelize: Sequelize,
	chave: ChaveDefesa,
	codigoDocente: string,
	horas: string[],
	t: Transaction,
): Promise<void> {
	if (horas.length === 0) {
		// Marca "nada retirado" ('{}') sem apagar o que já está na lista.
		await sequelize.query(
			`UPDATE public.defesa SET horarios_retirados = COALESCE(horarios_retirados, '{}')
			  WHERE id_tcc = :idTcc AND fase = :fase AND membro_banca = :codigoDocente`,
			{ replacements: { ...chave, codigoDocente }, transaction: t },
		);
		return;
	}
	await sequelize.query(
		`UPDATE public.defesa
		    SET horarios_retirados = ARRAY(
		          SELECT DISTINCT h FROM unnest(
		            COALESCE(horarios_retirados, ARRAY[(data_defesa AT TIME ZONE 'UTC')::time]) || CAST(:horas AS time[])
		          ) AS h WHERE h IS NOT NULL ORDER BY h)
		  WHERE id_tcc = :idTcc AND fase = :fase AND membro_banca = :codigoDocente`,
		{ replacements: { ...chave, codigoDocente, horas: `{${horas.join(",")}}` }, transaction: t },
	);
}

/** Esvazia a lista da defesa do membro (os horários dela foram devolvidos ou repassados). */
export async function limparHorariosRetirados(sequelize: Sequelize, chave: ChaveDefesa, codigoDocente: string, t: Transaction): Promise<void> {
	await sequelize.query(
		`UPDATE public.defesa SET horarios_retirados = '{}' WHERE id_tcc = :idTcc AND fase = :fase AND membro_banca = :codigoDocente`,
		{ replacements: { ...chave, codigoDocente }, transaction: t },
	);
}

/**
 * Tira da disponibilidade do docente o horário da defesa e os vizinhos de ±30 min. Com `defesa`,
 * acrescenta os horários que existiam (e saíram) à lista `horarios_retirados` da linha do membro,
 * para que só eles voltem depois. Retorna os horários removidos ("HH:MM:SS").
 */
export async function retirarHorariosBanca(
	sequelize: Sequelize,
	oferta: OfertaHorarios,
	codigoDocente: string,
	dataDefesa: Date,
	t: Transaction,
	defesa?: ChaveDefesa,
): Promise<string[]> {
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
	const lista = [...new Set(removidos.map((r) => String(r.hora_defesa).slice(0, 8)))];
	if (defesa) await acrescentarHorariosRetirados(sequelize, defesa, codigoDocente, lista, t);
	return lista;
}

/**
 * Devolve ao docente os horários que o agendamento tirou dele (`retirados`, da coluna
 * horarios_retirados). Defesa antiga (`retirados` = null) devolve só a hora da defesa. Não devolve
 * horários passados nem fora da grade. Um horário a menos de 1 h de outra defesa do docente não
 * volta agora: passa para a lista dessa outra defesa e volta quando ela sair.
 * Chame depois de a defesa sair (ou mudar de data) no banco, na mesma transação: as defesas que
 * continuam marcadas para o docente seguram os horários delas. Retorna quantos horários foram inseridos.
 */
export async function restaurarHorariosBanca(
	sequelize: Sequelize,
	oferta: OfertaHorarios,
	codigoDocente: string,
	dataDefesa: Date,
	retirados: string[] | null,
	t: Transaction,
): Promise<number> {
	const { data, hora } = partesDefesa(dataDefesa);
	const candidatos = (retirados ?? [hora]).map((h) => h.slice(0, 8)).filter((h) => horarioNaGrade(h));
	if (candidatos.length === 0) return 0;

	const outras = await sequelize.query<{ id_tcc: number; fase: number; data_defesa: Date }>(
		`SELECT id_tcc, fase, data_defesa FROM public.defesa
		  WHERE membro_banca = :codigoDocente AND data_defesa IS NOT NULL
		    AND data_defesa >= :inicio AND data_defesa < :inicio::timestamptz + interval '1 day'`,
		{ replacements: { codigoDocente, inicio: `${data}T00:00:00Z` }, type: QueryTypes.SELECT, transaction: t },
	);
	const ocupados = outras.map((o) => ({ chave: { idTcc: Number(o.id_tcc), fase: Number(o.fase) }, minutos: minutosDoDia(partesDefesa(o.data_defesa).hora) }));
	const agora = agoraParede();

	let inseridos = 0;
	for (const h of candidatos) {
		if (`${data}T${h.slice(0, 5)}` <= agora) continue;
		const bloqueio = ocupados
			.filter((o) => Math.abs(o.minutos - minutosDoDia(h)) < DURACAO_BANCA_MINUTOS)
			.sort((a, b) => Math.abs(a.minutos - minutosDoDia(h)) - Math.abs(b.minutos - minutosDoDia(h)))[0];
		if (bloqueio) {
			// Segue retirado, agora por conta da outra defesa: volta quando ela sair.
			await acrescentarHorariosRetirados(sequelize, bloqueio.chave, codigoDocente, [h], t);
			continue;
		}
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

/**
 * Conflito de agenda (a mesma regra da tela de agendamento, agora na API): nenhum membro pode ter outra
 * banca, de qualquer TCC, fase ou curso, a menos de DURACAO_BANCA_MINUTOS do horário da defesa. Antes de
 * conferir, trava cada docente (em ordem alfabética, sem risco de deadlock) até o fim da transação: duas
 * gravações simultâneas do mesmo docente ficam em fila e a segunda já enxerga a primeira.
 * `membros` leva o docente e o horário da defesa dele nesta banca; a própria defesa (TCC e fase) não conta.
 */
export async function exigirSemConflitoAgenda(
	sequelize: Sequelize,
	membros: Map<string, Date>,
	idTcc: number,
	fase: number,
	t: Transaction,
): Promise<void> {
	const codigos = [...membros.keys()].filter(Boolean).sort();
	if (codigos.length === 0) return;
	for (const codigo of codigos) {
		await sequelize.query("SELECT pg_advisory_xact_lock(hashtext(:chave))", {
			replacements: { chave: `banca:${codigo}` },
			type: QueryTypes.SELECT,
			transaction: t,
		});
	}
	const nomes: string[] = [];
	for (const [codigo, data] of membros) {
		if (!codigo) continue;
		const [conflito] = await sequelize.query<{ nome: string }>(
			`SELECT COALESCE(doc.nome, d.membro_banca) AS nome
			   FROM public.defesa d
			   LEFT JOIN public.docente doc ON doc.codigo = d.membro_banca
			  WHERE d.membro_banca = :codigo
			    AND d.data_defesa IS NOT NULL
			    AND NOT (d.id_tcc = :idTcc AND d.fase = :fase)
			    AND ABS(EXTRACT(EPOCH FROM (d.data_defesa - CAST(:data AS timestamptz)))) < :janela * 60
			  LIMIT 1`,
			{
				replacements: { codigo, idTcc, fase, data: data.toISOString(), janela: DURACAO_BANCA_MINUTOS },
				type: QueryTypes.SELECT,
				transaction: t,
			},
		);
		if (conflito) nomes.push(conflito.nome);
	}
	if (nomes.length === 0) return;
	throw new HttpException(
		{
			message: `Conflito de agenda: ${nomes.join(", ")} já ${nomes.length === 1 ? "possui" : "possuem"} banca agendada a menos de 1 h deste horário (cada banca dura 1 h). Escolha outro horário ou solicite ajuste de disponibilidade.`,
		},
		409,
	);
}
