import { HttpException, Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { Sequelize } from "sequelize";
import { CONVITE_ENCERRADO_COORDENACAO } from "../common/convites";
import { ConviteEntity } from "../database/entities";
import { DocentesRepository } from "../docentes/docentes.repository";
import { AvisosTccService } from "../notificacoes/avisos-tcc.service";
import { OrientacoesRepository } from "../orientacoes/orientacoes.repository";
import { TemasTccRepository } from "../temas-tcc/temas-tcc.repository";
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

		const dadosConvite: Partial<ConviteEntity> = {
			id_tcc: formData.id_tcc,
			codigo_docente: formData.codigo_docente,
			data_envio: new Date(),
			mensagem_envio: formData.mensagem_envio || "Convite para orientação de TCC",
			aceito: formData.orientacao || false,
			mensagem_feedback: formData.mensagem_feedback || "",
			data_feedback: formData.data_feedback || undefined,
			orientacao: formData.orientacao === undefined ? true : formData.orientacao,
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
	async responderConvite(id: number, codigoDocente: string, fase: number, aceito: boolean, mensagem?: string): Promise<void> {
		// Convite de orientação aceito depois que o TCC já tem outro orientador principal: recusa o aceite
		// (antes virava coorientação sem ninguém perceber). Coorientação é registrada pela coordenação.
		if (aceito) {
			const convite = await this.convitesRepository.obterConvitePorIdEDocente(id, codigoDocente, fase);
			if (convite?.orientacao) {
				const orientadorAtual = await this.orientacoesRepository.obterCodigoOrientador(id);
				if (orientadorAtual && orientadorAtual !== codigoDocente) {
					throw new HttpException({ message: "Este TCC já tem orientador" }, 409);
				}
			}
		}

		const transaction = await this.sequelize.transaction();

		try {
			const updateData = {
				aceito,
				data_feedback: new Date(),
				mensagem_feedback: mensagem || (aceito ? "Convite aceito" : "Convite rejeitado"),
			};

			const sucesso = await this.convitesRepository.atualizarConvite(id, codigoDocente, fase, updateData, transaction);

			if (!sucesso) {
				throw new HttpException({ message: "Convite não encontrado" }, 404);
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
				}

				try {
					const trabalhoConclusao = await this.convitesRepository.obterTrabalhoConclusaoPorId(id);

					if (trabalhoConclusao) {
						const { ano, semestre, id_curso, fase: faseTrabalho } = trabalhoConclusao;
						const docenteOferta = await this.temasTccRepository.buscarOfertaDocente(
							ano,
							semestre,
							String(id_curso),
							codigoDocente,
							faseTrabalho,
						);

						if (docenteOferta && docenteOferta.vagas > 0) {
							await docenteOferta.update({ vagas: docenteOferta.vagas - 1 });
						}
					}
				} catch {
					// Não falha a operação principal se a atualização de vagas falhar (igual ao legado).
				}
			}

			await transaction.commit();
		} catch (error) {
			await transaction.rollback();
			throw error;
		}
		await this.avisos.conviteRespondido(id, codigoDocente, fase, aceito, mensagem);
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
