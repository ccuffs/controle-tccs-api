import { AllowNull, AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from "sequelize-typescript";

/** Notificação dentro do sistema (sino do topo); gravada por src/notificacoes/notificacoes.service.ts. */
@Table({ modelName: "Notificacao", tableName: "notificacao", schema: "public", timestamps: true })
export class NotificacaoEntity extends Model {
	@PrimaryKey
	@AutoIncrement
	@Column(DataType.INTEGER)
	declare id: number;

	@AllowNull(false)
	@Column(DataType.STRING)
	declare id_usuario: string;

	@AllowNull(false)
	@Column(DataType.STRING(40))
	declare tipo: string;

	@AllowNull(false)
	@Column(DataType.STRING(200))
	declare titulo: string;

	@Column(DataType.STRING(500))
	declare texto: string | null;

	/** docente, discente ou coordenacao: perfil em que o link abre. */
	@AllowNull(false)
	@Column(DataType.STRING(20))
	declare perfil: string;

	/** Caminho dentro do perfil (ex.: "convites"). */
	@Column(DataType.STRING(300))
	declare link: string | null;

	@Column(DataType.INTEGER)
	declare id_tcc: number | null;

	@Column(DataType.STRING(150))
	declare chave: string | null;

	@Column(DataType.DATE)
	declare lida_em: Date | null;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;
}
