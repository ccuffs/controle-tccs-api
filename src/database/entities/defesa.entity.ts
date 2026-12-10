import { AllowNull, BelongsTo, Column, Default, Model, PrimaryKey, Table, DataType } from "sequelize-typescript";
import type { NonAttribute } from "sequelize";
import { DocenteEntity } from "./docente.entity";
import { TrabalhoConclusaoEntity } from "./trabalho-conclusao.entity";

@Table({
	modelName: "Defesa", tableName: "defesa", schema: "public", timestamps: true })
export class DefesaEntity extends Model {
	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare id_tcc: number;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.STRING)
	declare membro_banca: string;

	@PrimaryKey
	@AllowNull(false)
	@Column(DataType.INTEGER)
	declare fase: number;

	@Column(DataType.DATE)
	declare data_defesa: Date | null;

	@Column(DataType.FLOAT)
	declare avaliacao: number | null;

	/** Sala ou link da defesa; replicado em todas as linhas (membros) da mesma defesa, como data_defesa. */
	@Column(DataType.STRING)
	declare local: string | null;

	@AllowNull(false)
	@Default(false)
	@Column(DataType.BOOLEAN)
	declare orientador: boolean;

	/**
	 * Horários ("HH:MM:SS") que o agendamento tirou da disponibilidade deste membro; só eles voltam
	 * quando a defesa é cancelada ou muda. NULL = defesa anterior à coluna (devolve só a hora da defesa).
	 * Mantido por src/common/horarios-banca.ts.
	 */
	@Column(DataType.ARRAY(DataType.TIME))
	declare horarios_retirados: string[] | null;

	/** Login de quem criou a linha (ou "db:<usuário>"); preenchido pelo trigger registrar_autor_alteracao. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare createdBy: string | null;

	/** Login de quem alterou a linha por último (ou "db:<usuário>"); preenchido pelo trigger. */
	@Column({ type: DataType.STRING(100), allowNull: true })
	declare updatedBy: string | null;

	@BelongsTo(() => TrabalhoConclusaoEntity, { foreignKey: "id_tcc", targetKey: "id" })
	declare trabalhoConclusao?: NonAttribute<TrabalhoConclusaoEntity>;

	@BelongsTo(() => DocenteEntity, {
		foreignKey: "membro_banca",
		targetKey: "codigo",
		as: "membroBanca",
	})
	declare membroBanca?: NonAttribute<DocenteEntity>;
}
