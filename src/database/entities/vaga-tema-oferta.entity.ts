import { AllowNull, BelongsTo, Column, Default, Model, PrimaryKey, Table, DataType } from "sequelize-typescript";
import type { NonAttribute } from "sequelize";
import { TemaTccEntity } from "./tema-tcc.entity";

/** Vagas restantes de orientação de uma tema no curso/período (fase 1). Sem linha = segue o nível de cima; 0 = por demanda. */
@Table({ modelName: "VagaTemaOferta", tableName: "vaga_tema_oferta", schema: "public", timestamps: true })
export class VagaTemaOfertaEntity extends Model {
	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare ano: number;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare semestre: number;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare id_curso: number;

	@PrimaryKey
	@AllowNull(false)
	@Default(1)
	@Column(DataType.INTEGER)
	declare fase: number;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare id_tema_tcc: number;

	@AllowNull(false)
	@Default(0)
	@Column(DataType.INTEGER)
	declare vagas: number;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;

	@BelongsTo(() => TemaTccEntity, { foreignKey: "id_tema_tcc", targetKey: "id" })
	declare temaTcc?: NonAttribute<TemaTccEntity>;
}
