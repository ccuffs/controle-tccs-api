import { HttpException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import * as fs from "fs/promises";
import * as path from "path";
import { DatasDefesaRepository } from "../datas-defesa/datas-defesa.repository";
import { DefesaEntity, OrientacaoEntity, TrabalhoConclusaoEntity } from "../database/entities";
import { DocentesRepository } from "../docentes/docentes.repository";
import { escaparHtml } from "../common/escapar-html";
import { exigirTccAtivo } from "../common/desistencia";
import { agoraParede } from "../common/prazos-tcc";
import { AvisosTccService } from "../notificacoes/avisos-tcc.service";
import { AdicionarMembroExternoDto } from "./dto/membro-externo.dto";
import { AgendarDefesaDto } from "./dto/agendar-defesa.dto";
import { AtualizarDefesaDto } from "./dto/atualizar-defesa.dto";
import { CriarDefesaDto } from "./dto/criar-defesa.dto";
import { GerenciarBancaDto } from "./dto/gerenciar-banca.dto";
import { AutorBanca, DefesasRepository, FiltrosDefesas, HorariosAdjacentes } from "./defesas.repository";

/** Porta dos horários auxiliares de src/services/defesa-service.js. Grade de horários
 * das bancas vai de 13:30 a 21:30 em intervalos de 30 minutos. */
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

async function converterImagemBase64(caminhoImagem: string): Promise<string> {
	try {
		const buf = await fs.readFile(caminhoImagem);
		const ext = path.extname(caminhoImagem).toLowerCase();
		const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
		return `data:${mime};base64,${buf.toString("base64")}`;
	} catch {
		return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	}
}

function gerarHtmlBancaMembro(defesa: DefesaEntity, isPresidente: boolean): string {
	const docente = defesa.membroBanca!;
	const titulo = isPresidente ? "Presidente (orientador(a)):" : "Membro:";

	const instituicao = docente.externo && docente.instituicao ? docente.instituicao : "Universidade Federal da Fronteira Sul";

	const avaliacaoTexto = defesa.avaliacao != null ? String(defesa.avaliacao).replace(".", ",") : "_______";

	return `
	<table class="membro">
		<colgroup>
			<col class="col-info">
			<col class="col-assinatura">
		</colgroup>
		<tr>
			<td colspan="2" class="role">${titulo} ${escaparHtml(docente.nome)}</td>
		</tr>
		<tr class="dados-membro">
			<td class="info-membro">
				<p>Email: ${escaparHtml(docente.email) || "___________________________"}</p>
				<p>Institui&ccedil;&atilde;o: ${escaparHtml(instituicao)}</p>
				<p>Avalia&ccedil;&atilde;o: ${avaliacaoTexto}</p>
			</td>
			<td class="sig-banca">
				<span></span>
				<small>Assinatura</small>
			</td>
		</tr>
	</table>`;
}

@Injectable()
export class DefesasService {
	constructor(
		private readonly defesasRepository: DefesasRepository,
		private readonly docentesRepository: DocentesRepository,
		@InjectModel(OrientacaoEntity)
		private readonly orientacaoModel: typeof OrientacaoEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly tccModel: typeof TrabalhoConclusaoEntity,
		private readonly datasDefesaRepository: DatasDefesaRepository,
		private readonly avisos: AvisosTccService,
	) {}

	/**
	 * Aviso (sem bloqueio) quando a data da defesa fica fora do período de defesas cadastrado para a
	 * oferta (curso, período e fase da defesa), ou quando não há período cadastrado. `dataYmd` é
	 * AAAA-MM-DD (o horário local é gravado como UTC; a comparação é de texto, sem fuso).
	 */
	async verificarJanela(idTcc: number, fase: number, dataYmd: string): Promise<string | undefined> {
		const tcc = await this.tccModel.findByPk(idTcc, { attributes: ["ano", "semestre", "id_curso"] });
		if (!tcc) return undefined;
		const janela = await this.datasDefesaRepository.obterDatasDefesaPorOferta(
			String(tcc.ano),
			String(tcc.semestre),
			String(tcc.id_curso),
			String(fase),
		);
		const ymd = (d: unknown) => (d ? new Date(d as string).toISOString().slice(0, 10) : null);
		const inicio = ymd(janela?.inicio);
		const fim = ymd(janela?.fim);
		if (!inicio || !fim) return "O período de defesas desta oferta ainda não foi cadastrado.";
		if (dataYmd < inicio || dataYmd > fim) {
			const br = (d: string) => d.split("-").reverse().join("/");
			return `A data escolhida está fora do período de defesas (${br(inicio)} a ${br(fim)}).`;
		}
		return undefined;
	}

	/**
	 * Data e hora de defesa que já passaram (`alvo` = "AAAA-MM-DDTHH:MM", hora de parede de Chapecó,
	 * comparada com `agoraParede()`). Discente e orientador recebem 400; a coordenação pode registrar
	 * uma defesa retroativa e recebe só o aviso. Chame antes de gravar.
	 */
	verificarDataPassada(alvo: string, coordenacao: boolean): string | undefined {
		if (alvo.slice(0, 16) >= agoraParede()) return undefined;
		if (!coordenacao) {
			throw new HttpException(
				{ message: "Não é possível agendar em data e horário que já passaram. Escolha um horário a partir de agora." },
				400,
			);
		}
		return "A data escolhida já passou; a defesa foi registrada como retroativa.";
	}

	obterTodasDefesas(filtros: FiltrosDefesas, idsTcc?: number[]): Promise<DefesaEntity[]> {
		return this.defesasRepository.obterTodasDefesas(filtros, idsTcc);
	}

	obterDefesasPorTcc(idTcc: number): Promise<DefesaEntity[]> {
		return this.defesasRepository.obterDefesasPorTcc(idTcc);
	}

	async criarDefesa(formData: CriarDefesaDto): Promise<void> {
		if (!formData.membro_banca) {
			throw new HttpException({ message: "É necessário informar um membro da banca" }, 400);
		}

		const defesaExiste = await this.defesasRepository.verificarDefesaExiste(formData.id_tcc, formData.membro_banca);

		if (defesaExiste) {
			throw new HttpException(
				{ message: "Já existe uma defesa agendada para este TCC com este membro da banca" },
				400,
			);
		}

		await this.defesasRepository.criarDefesa(formData);
	}

	/** Ao lançar uma nota, a aprovação da fase é gravada assim que todos os membros tiverem avaliado. */
	async atualizarDefesa(idTcc: number, membroBanca: string, formData: AtualizarDefesaDto): Promise<boolean> {
		const fase = formData.fase ?? null;
		const completasAntes = formData.avaliacao !== undefined ? await this.defesasRepository.fasesComNotasCompletas(idTcc) : null;
		const atualizou = await this.defesasRepository.atualizarDefesa(idTcc, membroBanca, formData as unknown as Partial<DefesaEntity>, fase);
		if (atualizou && completasAntes) {
			const resultados = await this.defesasRepository.sincronizarAprovacaoPelasNotas(idTcc, fase !== null ? [Number(fase)] : undefined);
			await this.avisarResultado(idTcc, resultados, completasAntes);
		}
		return atualizou;
	}

	async registrarAvaliacaoDefesa(idTcc: number, avaliacao: number): Promise<boolean> {
		const completasAntes = await this.defesasRepository.fasesComNotasCompletas(idTcc);
		const atualizou = await this.defesasRepository.registrarAvaliacaoDefesa(idTcc, avaliacao);
		if (atualizou) await this.avisarResultado(idTcc, await this.defesasRepository.sincronizarAprovacaoPelasNotas(idTcc), completasAntes);
		return atualizou;
	}

	/**
	 * Resultado avisado quando a última nota da fase é lançada, e de novo só se uma nota corrigida
	 * inverter o resultado (corrigir sem mudar o resultado não gera aviso).
	 */
	private avisarResultado(idTcc: number, resultados: { fase: number; aprovado: boolean; mudou: boolean }[], completasAntes: Set<number>) {
		return this.avisos.resultadoDefesa(
			idTcc,
			resultados.filter((r) => r.mudou || !completasAntes.has(r.fase)),
		);
	}

	async deletarDefesa(idTcc: number, membroBanca: string, fase: number) {
		const antes = await this.avisos.situacaoDefesa(idTcc, fase);
		const resultado = await this.defesasRepository.deletarDefesaComRestauracao(idTcc, membroBanca, fase, calcularHorarios);
		if (resultado.sucesso) await this.avisos.defesaAlterada(idTcc, fase, antes, await this.avisos.situacaoDefesa(idTcc, fase));
		return resultado;
	}

	async gerenciarBancaDefesa(dados: GerenciarBancaDto, autor: AutorBanca) {
		if (!dados.id_tcc || !dados.fase || !Array.isArray(dados.membros_novos) || !Array.isArray(dados.membros_existentes)) {
			throw new HttpException({ message: "Parâmetros inválidos" }, 400);
		}

		await exigirTccAtivo(this.tccModel.sequelize!, Number(dados.id_tcc));
		const fase = Number(dados.fase);
		const antes = await this.avisos.situacaoDefesa(dados.id_tcc, fase);
		const resultado = await this.defesasRepository.gerenciarBancaDefesa({
			id_tcc: dados.id_tcc,
			fase: dados.fase,
			membros_novos: dados.membros_novos,
			membros_existentes: dados.membros_existentes,
			convites_banca_existentes: dados.convites_banca_existentes,
			orientador_codigo: dados.orientador_codigo,
			data_hora_defesa: dados.data_hora_defesa,
			alteracoes: dados.alteracoes,
			local: dados.local === undefined ? undefined : dados.local?.trim() || null,
			autor,
		});
		await this.avisos.defesaAlterada(dados.id_tcc, fase, antes, await this.avisos.situacaoDefesa(dados.id_tcc, fase));
		return resultado;
	}

	/**
	 * Só o local de uma defesa já agendada. O discente altera até a data e hora da defesa; orientador e
	 * coordenação, a qualquer momento. Avisa orientador e banca (e o discente) como "Local da defesa alterado".
	 */
	async alterarLocalDefesa(idTcc: number, fase: number, local: string | null | undefined, discente: boolean): Promise<void> {
		const agendada = (await this.defesasRepository.obterDefesasPorTcc(idTcc)).find((d) => Number(d.fase) === fase && d.data_defesa);
		if (!agendada?.data_defesa) {
			throw new HttpException({ message: "Defesa ainda não agendada" }, 404);
		}
		// Hora de parede gravada como UTC (ver verificarDataPassada).
		if (discente && agendada.data_defesa.toISOString().slice(0, 16) < agoraParede()) {
			throw new HttpException(
				{ message: "A defesa já aconteceu; peça ao orientador ou à coordenação para alterar o local." },
				400,
			);
		}
		const antes = await this.avisos.situacaoDefesa(idTcc, fase);
		await this.defesasRepository.atualizarLocal(idTcc, fase, local?.trim() || null);
		await this.avisos.defesaAlterada(idTcc, fase, antes, await this.avisos.situacaoDefesa(idTcc, fase));
	}

	async agendarDefesa(dados: AgendarDefesaDto) {
		if (
			!dados.id_tcc ||
			!dados.fase ||
			!dados.data ||
			!dados.hora ||
			!dados.codigo_orientador ||
			!Array.isArray(dados.membros_banca) ||
			dados.membros_banca.length !== 2
		) {
			throw new HttpException({ message: "Parâmetros inválidos" }, 400);
		}
		await exigirTccAtivo(this.tccModel.sequelize!, Number(dados.id_tcc));

		const fase = Number(dados.fase);
		const antes = await this.avisos.situacaoDefesa(dados.id_tcc, fase);
		const resultado = await this.defesasRepository.agendarDefesa(
			{
				id_tcc: dados.id_tcc,
				fase: dados.fase,
				data: dados.data,
				hora: dados.hora,
				codigo_orientador: dados.codigo_orientador,
				membros_banca: dados.membros_banca as [string, string],
				local: dados.local,
			},
			calcularHorarios,
		);
		await this.avisos.defesaAlterada(dados.id_tcc, fase, antes, await this.avisos.situacaoDefesa(dados.id_tcc, fase));
		return resultado;
	}

	async adicionarMembroExterno(idUsuario: string, dados: AdicionarMembroExternoDto) {
		if (!dados.id_tcc || dados.fase === undefined || !dados.docente) {
			throw new HttpException({ message: "Parâmetros obrigatórios ausentes" }, 400);
		}

		const docenteLogado = await this.docentesRepository.obterDocentePorUsuario(idUsuario);

		if (!docenteLogado) {
			throw new HttpException({ message: "Docente não encontrado para o usuário logado" }, 403);
		}

		const orientacaoExiste = await this.orientacaoModel.findOne({
			where: { id_tcc: dados.id_tcc, codigo_docente: docenteLogado.codigo, orientador: true },
		});

		if (!orientacaoExiste) {
			throw new HttpException({ message: "Apenas o orientador do TCC pode adicionar membros externos" }, 403);
		}

		// Confere antes de cadastrar o externo novo: se a banca já tem externo, nada é gravado.
		if (await this.defesasRepository.bancaTemMembroExterno(dados.id_tcc, Number(dados.fase))) {
			throw new HttpException({ message: "Já existe um membro externo nesta banca" }, 400);
		}

		// Só docente externo: um interno entra na banca pelo convite (e aceite), não por aqui.
		const somenteExterno = (docente: { externo?: boolean | null } | null) => {
			if (docente && !docente.externo) {
				throw new HttpException({ message: "Docente da UFFS entra na banca por convite, não como membro externo" }, 400);
			}
		};

		let codigoDocente = dados.docente.codigo;

		if (codigoDocente) {
			const existente = await this.docentesRepository.obterDocentePorCodigo(codigoDocente);
			if (!existente) throw new HttpException({ message: "Membro externo não encontrado" }, 404);
			somenteExterno(existente);
		} else {
			if (!dados.docente.email || !dados.docente.nome?.trim()) {
				throw new HttpException({ message: "Informe nome e e-mail do membro externo" }, 400);
			}
			let docenteExterno = await this.docentesRepository.obterDocentePorEmail(dados.docente.email);
			somenteExterno(docenteExterno);

			if (!docenteExterno) {
				const codigoBase = dados.docente.email
					.split("@")[0]
					.replace(/[^a-zA-Z0-9]/g, "-")
					.toLowerCase();
				const codigoGerado = `ext-${codigoBase}-${Date.now().toString(36)}`;

				docenteExterno = await this.docentesRepository.criarDocente({
					codigo: codigoGerado,
					nome: dados.docente.nome,
					email: dados.docente.email,
					siape: dados.docente.siape ?? undefined,
					externo: true,
					instituicao: dados.docente.instituicao,
				});
			}

			codigoDocente = docenteExterno.codigo;
		}

		const resultado = await this.defesasRepository.adicionarMembroExterno({
			id_tcc: dados.id_tcc,
			fase: dados.fase,
			codigo_docente: codigoDocente,
			data_hora_defesa: dados.data_hora_defesa,
		});

		if (!resultado.sucesso) {
			throw new HttpException({ message: resultado.motivo }, 400);
		}

		return { codigo_docente: codigoDocente };
	}

	async listarMembrosExternosTcc(idTcc: number) {
		const defesas = await this.defesasRepository.listarMembrosExternosTcc(idTcc);

		return defesas.map((d) => ({
			codigo: d.membroBanca!.codigo,
			nome: d.membroBanca!.nome,
			email: d.membroBanca!.email,
			siape: d.membroBanca!.siape,
			instituicao: d.membroBanca!.instituicao,
			fase: d.fase,
			data_defesa: d.data_defesa,
			avaliacao: d.avaliacao,
		}));
	}

	async removerMembroExterno(idUsuario: string, idTcc: number, codigoDocente: string, fase: number): Promise<void> {
		const docenteLogado = await this.docentesRepository.obterDocentePorUsuario(idUsuario);

		if (!docenteLogado) {
			throw new HttpException({ message: "Docente não encontrado para o usuário logado" }, 403);
		}

		const orientacaoExiste = await this.orientacaoModel.findOne({
			where: { id_tcc: idTcc, codigo_docente: docenteLogado.codigo, orientador: true },
		});

		if (!orientacaoExiste) {
			throw new HttpException({ message: "Apenas o orientador do TCC pode remover membros externos" }, 403);
		}

		const sucesso = await this.defesasRepository.removerMembroExterno(idTcc, codigoDocente, fase);

		if (!sucesso) {
			throw new HttpException({ message: "Membro externo não encontrado nesta banca" }, 404);
		}
	}

	/** Porta de `gerarAtaDefesa`: monta o HTML da ata substituindo placeholders no
	 * template `src/reports/ataBancaTCC.html` (o PDF é gerado no navegador, não aqui).
	 * O local vem da defesa gravada; `localSobrescrito` (query `?local=`) tem prioridade. */
	async gerarAtaDefesa(idTcc: number, fase: number, localSobrescrito?: string): Promise<string> {
		const dados = await this.defesasRepository.buscarDadosAta(idTcc, fase);

		if (!dados) {
			throw new HttpException({ message: "Defesa não encontrada" }, 404);
		}

		const { defesas, coOrientacao, tcc } = dados;

		const templatePath = path.join(__dirname, "..", "..", "src", "reports", "ataBancaTCC.html");
		let html = await fs.readFile(templatePath, "utf8");

		const logoBase64 = await converterImagemBase64(path.join(__dirname, "..", "..", "src", "reports", "logo.png"));
		html = html.replace(/src="logo\.png"/g, `src="${logoBase64}"`);

		const dicente = tcc.dicente;
		const curso = tcc.curso;
		const faseLabel = Number(fase) === 1 ? "I" : "II";

		const defesaOrientador = defesas.find((d) => d.orientador);
		const orientadorNome = defesaOrientador?.membroBanca?.nome || "___________________________";
		const siapeOrientador = defesaOrientador?.membroBanca?.siape;
		const local =
			localSobrescrito?.trim() ||
			defesaOrientador?.local?.trim() ||
			defesas.find((d) => d.local?.trim())?.local?.trim() ||
			"";

		const membrosNaoOrientadores = defesas.filter((d) => !d.orientador);
		let bancaHtml = "";
		if (defesaOrientador) {
			bancaHtml += gerarHtmlBancaMembro(defesaOrientador, true);
		}
		for (const d of membrosNaoOrientadores) {
			bancaHtml += gerarHtmlBancaMembro(d, false);
		}

		const coOrientadorNome = coOrientacao?.docente?.nome || "_______________________________________";
		const coOrientadorInstituicao =
			coOrientacao?.docente?.externo && coOrientacao?.docente?.instituicao
				? coOrientacao.docente.instituicao
				: coOrientacao
					? "Universidade Federal da Fronteira Sul"
					: "_____________________________________________";

		const totalMembros = defesas.length;
		const avaliacoes = defesas.map((d) => d.avaliacao).filter((a): a is number => a != null);
		const todasPreenchidas = avaliacoes.length === totalMembros && totalMembros > 0;
		const mediaNum = todasPreenchidas ? avaliacoes.reduce((s, v) => s + Number(v), 0) / avaliacoes.length : null;
		const mediaFinal = mediaNum !== null ? mediaNum.toFixed(1).replace(".", ",") : "___________";

		const aprovadoExplicito = Number(fase) === 2 ? tcc.aprovado_tcc : tcc.aprovado_projeto;
		let checkAprovado = "";
		let checkReprovado = "";

		if (aprovadoExplicito === true) {
			checkAprovado = "X";
		} else if (todasPreenchidas && mediaNum !== null) {
			if (mediaNum >= 6) {
				checkAprovado = "X";
			} else {
				checkReprovado = "X";
			}
		}

		let dataDefesaStr = "___/___/______";
		let horaDefesaStr = "___h___";
		const dataDefesaRaw = defesaOrientador?.data_defesa || defesas[0]?.data_defesa;
		if (dataDefesaRaw) {
			const iso = new Date(dataDefesaRaw).toISOString();
			const [ano, mes, dia] = iso.split("T")[0].split("-");
			dataDefesaStr = `${dia}/${mes}/${ano}`;
			horaDefesaStr = `${iso.slice(11, 13)}h${iso.slice(14, 16)}`;
		}

		const comentariosTcc = tcc.comentarios_tcc?.trim() || "";
		const parecerConteudo = comentariosTcc
			? `<p style="margin:4px 0; white-space:pre-wrap; line-height:1.6;">${escaparHtml(comentariosTcc)}</p>`
			: `<span class="linha"></span><span class="linha"></span><span class="linha"></span>`;

		// Texto vindo do banco ou da query sai escapado; `bancaHtml` e `parecerConteudo` já são HTML
		// montado aqui (com os valores escapados). Substituição por função: `$&`, `$'` etc. no texto
		// não são interpretados como padrões do `replace`.
		const texto = (valor: unknown) => () => escaparHtml(valor);
		const html_ = (valor: string) => () => valor;
		html = html
			.replace(/#nomeCurso#/g, texto(curso?.nome || "Ciência da Computação"))
			.replace(/#tccFase#/g, texto(faseLabel))
			.replace(/#nomeAluno#/g, texto(dicente?.nome || "___________________________"))
			.replace(/#matriculaAluno#/g, texto(dicente?.matricula ?? "___________________________"))
			.replace(/#titulo#/g, texto(tcc.titulo || "___________________________"))
			.replace(/#orientador#/g, texto(orientadorNome))
			.replace(/#siapeOrientador#/g, texto(siapeOrientador ? String(siapeOrientador) : "___________________________"))
			.replace(/#coOrientador#/g, texto(coOrientadorNome))
			.replace(/#coOrientadorInstituicao#/g, texto(coOrientadorInstituicao))
			.replace(/#bancaHtml#/g, html_(bancaHtml))
			.replace(/#checkMencaoHonrosa#/g, "")
			.replace(/#checkAprovado#/g, checkAprovado)
			.replace(/#checkAprovadoCondicionalmente#/g, "")
			.replace(/#checkReprovado#/g, checkReprovado)
			.replace(/#mediaFinal#/g, mediaFinal)
			.replace(/#dataDefesa#/g, dataDefesaStr)
			.replace(/#horaDefesa#/g, horaDefesaStr)
			.replace(/#local#/g, texto(local))
			.replace(/#parecerConteudo#/g, html_(parecerConteudo));

		return html;
	}
}
