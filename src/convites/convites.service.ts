import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { Sequelize } from "sequelize";
import { CONVITE_ENCERRADO_COORDENACAO } from "../common/convites";
import { exigirTccAtivo } from "../common/desistencia";
import { ConviteEntity } from "../database/entities";
import { DocentesRepository } from "../docentes/docentes.repository";
import { AvisosTccService } from "../notificacoes/avisos-tcc.service";
import { OrientacoesRepository } from "../orientacoes/orientacoes.repository";
import { FASE_VAGAS, TemasTccRepository } from "../temas-tcc/temas-tcc.repository";
import { ConvitesRepository, FiltrosConvites, FiltrosTccConvite } from "./convites.repository";
import { CriarConviteDto } from "./dto/criar-convite.dto";

@Injectable()
export class ConvitesService {
	constructor(
		private readonly convitesRepository: ConvitesRepository,
		private readonly docentesRepository: DocentesRepository,
		private readonly temasTccRepository: TemasTccRepository,
		private readonly orientacoesRepository: OrientacoesRepository,
		@InjectConnection() private readonly sequelize: Sequelize,
		private readonly avisos: AvisosTccService,
	) {}

	obterTodosConvites(filtros: FiltrosConvites): Promise<ConviteEntity[]> {
		return this.convitesRepository.obterTodosConvites(filtros);
	}

	async criarConvite(formData: CriarConviteDto): Promise<void> {
		await exigirTccAtivo(this.sequelize, formData.id_tcc);
		const fase = formData.fase === undefined ? 1 : formData.fase;
		// A chave do convite é TCC + docente + fase: não há como ter uma segunda linha. O encerrado pela
		// coordenação é reaberto (D2-06); o recusado pelo docente e o pendente ou aceito continuam bloqueados.
		const existente = await this.convitesRepository.obterConvitePorIdEDocente(formData.id_tcc, formData.codigo_docente, fase);
		const reabrir = Boolean(existente && existente.mensagem_feedback === CONVITE_ENCERRADO_COORDENACAO && !existente.aceito);
		if (existente && !reabrir) {
			const recusado = existente.data_feedback !== null && !existente.aceito;
			throw new HttpException(
				{
					message: recusado
						? "Este docente já recusou seu convite neste TCC. Convide outro docente."
						: `Já existe um convite ${existente.aceito ? "aceito" : "pendente"} para este docente neste TCC.`,
				},
				400,
			);
		}

		const ehOrientacao = formData.orientacao === undefined ? true : formData.orientacao;
		const idTema = ehOrientacao ? await this.validarTema(formData.id_tema_tcc ?? null, formData.codigo_docente, true) : null;

		const dadosConvite: Partial<ConviteEntity> = {
			id_tcc: formData.id_tcc,
			id_tema_tcc: idTema,
			codigo_docente: formData.codigo_docente,
			data_envio: new Date(),
			mensagem_envio: formData.mensagem_envio || "Convite para orientação de TCC",
			aceito: formData.orientacao || false,
			mensagem_feedback: formData.mensagem_feedback || "",
			data_feedback: formData.data_feedback || undefined,
			orientacao: ehOrientacao,
			fase,
		};

		if (reabrir) {
			await this.convitesRepository.atualizarConvite(formData.id_tcc, formData.codigo_docente, fase, {
				...dadosConvite,
				data_feedback: dadosConvite.data_feedback ?? null,
			});
		} else {
			await this.convitesRepository.criarConvite(dadosConvite);
		}
		// Convite sem resposta (enviado pelo discente): avisa o docente.
		if (!dadosConvite.data_feedback) {
			await this.avisos.conviteCriado(formData.id_tcc, formData.codigo_docente, fase, dadosConvite.orientacao !== false);
		}
	}

	/** Porta de `respondeConvite`: transação única cobrindo update do convite, criação de
	 * orientação (se aceito e for convite de orientação) e decremento de vagas na oferta. */
	/** `mensagem` (opcional) é o motivo escrito por quem respondeu; sem ela, fica o texto padrão. */
	/** `idTema` (só no aceite de orientação): undefined mantém o tema do convite; null tira; número troca. */
	async responderConvite(
		id: number,
		codigoDocente: string,
		fase: number,
		aceito: boolean,
		mensagem?: string,
		idTema?: number | null,
	): Promise<void> {
		// Convite já respondido (inclusive encerrado pela coordenação ou pela desistência): não se responde de novo.
		const existente = await this.convitesRepository.obterConvitePorIdEDocente(id, codigoDocente, fase);
		if (!existente) throw new HttpException({ message: "Convite não encontrado" }, 404);
		if (existente.data_feedback) throw new HttpException({ message: "Este convite já foi respondido." }, 409);
		// TCC desistente: o docente ainda pode recusar, mas não aceitar.
		if (aceito) await exigirTccAtivo(this.sequelize, id);
		// Convite de orientação aceito depois que o TCC já tem outro orientador principal: recusa o aceite
		// (antes virava coorientação sem ninguém perceber). Coorientação é registrada pela coordenação.
		if (aceito) {
			if (existente.orientacao) {
				const orientadorAtual = await this.orientacoesRepository.obterCodigoOrientador(id);
				if (orientadorAtual && orientadorAtual !== codigoDocente) {
					throw new HttpException({ message: "Este TCC já tem orientador" }, 409);
				}
			}
		}

		// O docente pode trocar (ou tirar) o tema sugerido pelo discente ao aceitar; vale só um tema dele.
		const temaEscolhido = aceito && idTema !== undefined ? await this.validarTema(idTema, codigoDocente, false) : undefined;

		const transaction = await this.sequelize.transaction();

		try {
			const updateData: Partial<ConviteEntity> = {
				aceito,
				data_feedback: new Date(),
				mensagem_feedback: mensagem || (aceito ? "Convite aceito" : "Convite rejeitado"),
				...(temaEscolhido !== undefined ? { id_tema_tcc: temaEscolhido } : {}),
			};

			const sucesso = await this.convitesRepository.atualizarConvite(id, codigoDocente, fase, updateData, transaction, true);

			if (!sucesso) {
				throw new HttpException({ message: "Este convite já foi respondido." }, 409);
			}

			const conviteInfo = await this.convitesRepository.obterConvitePorIdEDocente(id, codigoDocente, fase);

			if (aceito && conviteInfo && conviteInfo.orientacao === true) {
				const orientacaoExiste = await this.orientacoesRepository.verificarOrientacaoExiste(
					codigoDocente,
					id,
					transaction,
				);

				if (!orientacaoExiste) {
					const orientadorExiste = await this.orientacoesRepository.verificarOrientadorExiste(id, transaction);

					await this.orientacoesRepository.criarOrientacao(
						{ codigo_docente: codigoDocente, id_tcc: id, orientador: !orientadorExiste },
						transaction,
					);
					// Virou o orientador principal: encerra os demais convites de orientação pendentes.
					if (!orientadorExiste) await this.orientacoesRepository.registrarOrientadorNosConvites(id, codigoDocente, transaction);

					// Vagas (restantes) do TCC I: desconta do geral e, com tema, do tema e da área dele.
					// Na mesma transação: se o desconto falhar, o aceite não é gravado.
					const tcc = await this.convitesRepository.obterTrabalhoConclusaoPorId(id);
					if (tcc && Number(tcc.fase) === FASE_VAGAS) {
						await this.temasTccRepository.descontarVaga(
							{ ano: tcc.ano, semestre: tcc.semestre, id_curso: Number(tcc.id_curso) },
							codigoDocente,
							temaEscolhido !== undefined ? temaEscolhido : (conviteInfo.id_tema_tcc ?? null),
							transaction,
						);
					}
				}
			}

			await transaction.commit();
		} catch (error) {
			await transaction.rollback();
			throw error;
		}
		await this.avisos.conviteRespondido(id, codigoDocente, fase, aceito, mensagem);
	}

	/**
	 * Tema do convite: precisa existir e ser do docente convidado (e estar ativo, quando quem escolhe é
	 * o discente). null = sem tema. Devolve o id validado.
	 */
	private async validarTema(idTema: number | null, codigoDocente: string, exigirAtivo: boolean): Promise<number | null> {
		if (idTema === null) return null;
		const tema = Number.isInteger(idTema) ? await this.temasTccRepository.obterTemaTccPorId(idTema) : null;
		if (!tema || tema.codigo_docente !== codigoDocente || (exigirAtivo && !tema.ativo)) {
			throw new HttpException(
				{ message: exigirAtivo ? "Tema inválido: escolha um tema ativo do docente convidado." : "Tema inválido: escolha um dos seus temas." },
				400,
			);
		}
		return Number(tema.id);
	}

	/** Fase do TCC (1 ou 2), ou null se ele não existir. */
	async obterFaseTcc(idTcc: number): Promise<number | null> {
		const tcc = await this.convitesRepository.obterTrabalhoConclusaoPorId(idTcc);
		return tcc ? tcc.fase : null;
	}

	obterConvite(id: number, codigoDocente: string, fase: number) {
		return this.convitesRepository.obterConvitePorIdEDocente(id, codigoDocente, fase);
	}

	async deletarConvite(id: number, codigoDocente: string, fase: number): Promise<boolean> {
		const sucesso = await this.convitesRepository.deletarConvite(id, codigoDocente, fase);
		if (sucesso) await this.avisos.conviteExcluido(id, codigoDocente, fase);
		return sucesso;
	}

	async obterConvitesDocente(codigo: string, filtrosTcc: FiltrosTccConvite = {}): Promise<ConviteEntity[]> {
		const docente = await this.docentesRepository.obterDocentePorUsuario(codigo);

		if (!docente) {
			throw new HttpException({ message: "Docente não encontrado para este usuário" }, 404);
		}

		return this.convitesRepository.obterConvitesDocente(docente.codigo, filtrosTcc);
	}
}
