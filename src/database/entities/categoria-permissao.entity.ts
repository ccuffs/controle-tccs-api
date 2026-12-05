import { AllowNull, Column, HasMany, Model, PrimaryKey, Table, DataType } from "sequelize-typescript";
import { PermissaoEntity } from "./permissao.entity";

@Table({
	modelName: "CategoriaPermissao", tableName: "categoria_permissao", schema: "public", timestamps: true })
export class CategoriaPermissaoEntity extends Model {
	@PrimaryKey
	@Column(DataType.STRING)
	declare codigo: string;

	@AllowNull(false)
	@Column(DataType.STRING)
	declare descricao: string;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;

	@HasMany(() => PermissaoEntity, {
		foreignKey: "codigo_categoria_permissao",
		sourceKey: "codigo",
		as: "permissoes",
	})
	declare permissoes?: PermissaoEntity[];
}
