// Precisa ser o primeiro import: módulos como AuthModule leem process.env.JWT_SECRET
// na própria definição (`JwtModule.register(...)`), avaliada em tempo de import — antes
// do ConfigModule.forRoot() rodar. Sem isso, o app assina tokens com o segredo padrão
// (hardcoded) e todo token real emitido depois falha na verificação ("invalid signature").
import "dotenv/config";
import "reflect-metadata";
import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import cors from "cors";
import helmet from "helmet";
import { join } from "path";
import { AppModule } from "./app.module";

async function bootstrap() {
	const app = await NestFactory.create<NestExpressApplication>(AppModule);

	app.use(cors());
	app.use(helmet());
	app.useStaticAssets(join(__dirname, "..", "src", "public"));

	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			// Mensagem em português no lugar das do class-validator (ex.: "codigo must be an integer number").
			exceptionFactory: (erros) => {
				const campos = [...new Set(erros.map((e) => e.property))];
				return new BadRequestException({
					message: `Dados inválidos: ${campos.join(", ")}.`,
					erros: erros.map((e) => ({ campo: e.property, regras: Object.keys(e.constraints ?? {}) })),
				});
			},
		}),
	);
	app.setGlobalPrefix("api", { exclude: ["/"] });

	const port = process.env.SERVERPORT || 3010;
	await app.listen(port);
	console.log(`Servidor rodando na porta ${port}.`);
}

bootstrap();
