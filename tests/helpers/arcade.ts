/** Respostas certas da campanha demo v1, por desafio (na ordem em que aparecem). */
export const DEMO_ANSWERS: Record<string, unknown> = {
  'runa-abrir': { option: 'losango' },
  'runa-estrela': { option: 'chamar' },
  cristais: {
    assignments: { ambar: 'quente', ciano: 'frio', coral: 'quente', violeta: 'frio', cinza: 'neutro' },
  },
  'pares-runas': {
    pairs: { losango: 'abrir', circulo: 'fechar', triangulo: 'acender', quadrado: 'guardar' },
  },
  sequencia: { order: ['prisma', 'lasca-ciano', 'lasca-ambar', 'gema'] },
  registro: { blanks: { acao: 'Acende', temperatura: 'quente', guardiao: 'ômega' } },
};
