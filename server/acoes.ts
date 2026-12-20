// Todas as ações com sessão, agrupadas por área.
import consulta from "./acoes/consulta";
import clientes from "./acoes/clientes";
import notas from "./acoes/notas";
import visitas from "./acoes/visitas";
import stock from "./acoes/stock";
import organizacao from "./acoes/organizacao";

export const H: any = { ...consulta, ...clientes, ...notas, ...visitas, ...stock, ...organizacao };
