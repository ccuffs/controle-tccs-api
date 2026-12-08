// Precisa ser o primeiro import: módulos como AuthModule leem process.env.JWT_SECRET
// na própria definição (`JwtModule.register(...)`), avaliada em tempo de import — antes
// do ConfigModule.forRoot() rodar. Sem isso, `segredoJwt()` não encontra JWT_SECRET e o app não sobe.
// O arquivo é escolhido pela variável ENV (ver src/config/carregar-env.js). O caminho passa por
// ../src porque o .js não é copiado para dist/ e src/ e dist/ são pastas irmãs.
import path from "path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
require(path.join(__dirname, "..", "src", "config", "carregar-env.js"));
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

	// Atrás de proxy reverso (nginx etc.), TRUST_PROXY faz req.ip ser o IP do visitante
	// (X-Forwarded-For): número de proxies ("1") ou endereços/sub-redes ("loopback, 10.0.0.0/8").
	// Usado pelos limites por IP (agenda pública e login). Sem proxy, deixe sem definir.
	const trustProxy = process.env.TRUST_PROXY?.trim();
	if (trustProxy) app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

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
