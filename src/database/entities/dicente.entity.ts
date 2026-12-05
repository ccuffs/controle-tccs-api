import { AllowNull, BelongsTo, Column, HasMany, Model, PrimaryKey, Table, DataType } from "sequelize-typescript";
import type { NonAttribute } from "sequelize";
import { TrabalhoConclusaoEntity } from "./trabalho-conclusao.entity";
import { UsuarioEntity } from "./usuario.entity";
import { formatarNomeProprio } from "../../common/nome-proprio";

@Table({
	modelName: "Dicente", tableName: "dicente", schema: "public", timestamps: true })
export class DicenteEntity extends Model {
	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.BIGINT)
	declare matricula: string;

	/** Gravado como nome próprio ("Sophia Silveira Marques"), como o dos docentes, venha do
	 * cadastro, da edição ou da importação por PDF (que traz o nome em maiúsculas). */
	@AllowNull(false)
	@Column({
		type: DataType.STRING,
		set(this: DicenteEntity, valor: string | null) {
			this.setDataValue("nome", formatarNomeProprio(valor));
		},
	})
	declare nome: string;

	@AllowNull(false)
	@Column(DataType.STRING)
	declare email: string;

	@Column(DataType.STRING)
	declare id_usuario: string | null;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;

	@BelongsTo(() => UsuarioEntity, { foreignKey: "id_usuario", targetKey: "id" })
	declare usuario?: NonAttribute<UsuarioEntity>;

	@HasMany(() => TrabalhoConclusaoEntity, { foreignKey: "matricula", sourceKey: "matricula" })
	declare trabalhosConclusao?: TrabalhoConclusaoEntity[];
}
