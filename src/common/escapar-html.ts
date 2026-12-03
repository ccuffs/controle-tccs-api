/**
 * Escapa texto para inserir em HTML gerado no servidor (ata, declarações). O front abre esse HTML
 * numa aba da mesma origem (`window.open` + `document.write`): sem o escape, um título ou nome com
 * `<script>`/`onerror` rodaria com acesso ao token de quem abriu o documento.
 */
export function escaparHtml(valor: unknown): string {
	if (valor === null || valor === undefined) return "";
	return String(valor)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
