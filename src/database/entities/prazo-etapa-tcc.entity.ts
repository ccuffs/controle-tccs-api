import { AllowNull, BelongsTo, Column, DataType, Model, PrimaryKey, Table } from "sequelize-typescript";
import type { NonAttribute } from "sequelize";
import { CursoEntity } from "./curso.entity";

/**
 * Prazo de uma etapa (marco) numa oferta: curso, período e fase. Cadastrado no Calendário do
 * semestre; só sinaliza atraso, sem bloquear nada. Marcos válidos em src/common/prazos-tcc.ts.
 */
@Table({ modelName: "PrazoEtapaTcc", tableName: "prazo_etapa_tcc", schema: "public", timestamps: true })
export class PrazoEtapaTccEntity extends Model {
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
	@Column(DataType.INTEGER)
	declare fase: number;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.STRING(40))
	declare marco: string;

	/** AAAA-MM-DD. */
	@AllowNull(false)
	@Column(DataType.DATEONLY)
	declare data_limite: string;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;

	@BelongsTo(() => CursoEntity, { foreignKey: "id_curso", targetKey: "id", constraints: false })
	declare curso?: NonAttribute<CursoEntity>;
}
