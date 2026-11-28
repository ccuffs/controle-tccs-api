import { AllowNull, BelongsToMany, Column, Default, Model, PrimaryKey, Table, DataType } from "sequelize-typescript";
import { CursoEntity } from "./curso.entity";
import { GrupoEntity } from "./grupo.entity";
import { UsuarioCursoEntity } from "./usuario-curso.entity";
import { UsuarioGrupoEntity } from "./usuario-grupo.entity";

@Table({
	modelName: "Usuario", tableName: "usuario", schema: "public", timestamps: true })
export class UsuarioEntity extends Model {
	@PrimaryKey
	@Column(DataType.STRING)
	declare id: string;

	@Column(DataType.STRING)
	declare nome: string | null;

	@Column(DataType.STRING)
	declare email: string | null;

	@Column(DataType.STRING)
	declare passwd: string | null;

	/** false: ID UFFS obtido do e-mail sem confirmação no LDAP (ver migration 20261128000001). */
	@AllowNull(false)
	@Default(true)
	@Column(DataType.BOOLEAN)
	declare id_confirmado: boolean;

	@BelongsToMany(() => CursoEntity, {
		through: () => UsuarioCursoEntity,
		foreignKey: "id_usuario",
		otherKey: "id_curso",
		as: "cursos",
	})
	declare cursos?: CursoEntity[];

	@BelongsToMany(() => GrupoEntity, {
		through: () => UsuarioGrupoEntity,
		foreignKey: "id_usuario",
		otherKey: "id_grupo",
		as: "grupos",
	})
	declare grupos?: GrupoEntity[];
}
