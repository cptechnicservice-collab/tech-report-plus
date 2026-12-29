# Roadmap

## Conferência do cálculo da HOMAG
- [ ] Identificar o relatório e conferir o cálculo informado como errado; atualizar para o valor correto após confirmação do registro e dos valores pelo usuário, preservando dados e parcelas pagas.

## Estrela-guia — parcelas no total
- [x] Avisar quando as parcelas não fecham com o novo total e permitir ajustar somente as não pagas, preservando pagas, recebimentos e funcionamento offline.

## Etapa 1 — correções financeiras e alertas
- [x] A: centavos, categorias e conversão USD com pagamentos consistentes.
- [x] B: refeições USD separadas, preservando snapshots antigos.
- [x] C: avulsos no Caixa do mês.
- [x] D: sobreposição com confirmação persistida e selo discreto.
- [x] E: alterações após relatório com revisão ou confirmação explícita.
- [x] F: PDF sem logo, comprovantes ausentes e observação paginada.
- [x] Regressões antes das correções; 333 testes aprovados, verificação automática de tipos e build OK. Commit sem publicar.

- Conferência com dados simulados: Caixa de 23.055, avulso abrindo sua lista, aviso não bloqueante, Revisar sem gravar, Manter preservando total e concluído com informação neutra. PDF real de 5 páginas com 200 linhas, sem cortes; fila/cache cobertos por testes isolados, sem gravar dados reais.

## Peças no total do período em Resumos
- [x] Incluir peças no total mensal/anual, separadas de serviços e despesas, reaproveitando os valores já usados no gráfico.
- [x] Explicar a diferença para relatórios salvos sem alterar snapshots, banco ou permissões.
- [x] 312 testes aprovados, verificação automática de tipos e build OK; valores anuais e troca mensal conferidos no navegador em 440px, sem publicar.

## Opção Diária na alimentação
- [x] Ampliar o tipo salvo e a validação, mantendo registros e permissões existentes.
- [x] Adicionar seleção exclusiva, cálculo em R$/US$ e rótulos no Histórico, relatório, resumos e PDF.
- [x] Testar cálculo, exclusividade e PDF; 283 testes passaram e compilação automática OK, sem publicar.

## Seletor de moeda e valor padrão em dólar
- [x] Adicionar valor opcional de diária USD às vigências, sem mudar permissões ou dados existentes.
- [x] Trocar o switch por seletor R$/US$ e aplicar a prioridade cliente → padrão → último valor → 45.
- [x] Permitir editar o valor padrão nas tabelas Padrão e Cliente específico; 279 testes passaram e compilação automática OK, sem alterar a conversão dos relatórios.

## Cliente final e diária em dólar
- [x] Adicionar campos novos sem remover dados nem alterar permissões.
- [x] Incluir cliente final no formulário, rascunho, fila offline, atendimento parecido, histórico e relatórios.
- [x] Incluir diária em dólar, cotação obrigatória e cálculo misto preservando relatórios antigos.
- [x] Atualizar PDFs e testar cálculos, bloqueio de salvamento e reconstrução; 278 testes passaram e compilação automática OK, sem publicar.

## Criar relatório escolhendo apontamentos
- [x] Selecionar apontamentos de um cliente no Histórico, avisar vínculos existentes e levar a seleção ao relatório.
- [x] Permitir marcar/desmarcar apontamentos no relatório novo e calcular/salvar somente os escolhidos, preservando o modo edição.
- [x] Empilhar De/Até em telas estreitas; 270 testes passaram e compilação automática OK, sem navegador, migração ou publicação.

## Editar apontamentos dentro do relatório
- [x] Listar dados atuais com indicação de alteração e retornar ao relatório após editar/salvar.
- [x] Preparar comparação automaticamente, mantendo preços e peças salvos, sem gravar antes da confirmação.
- [x] Conter os campos De/Até em duas colunas sem largura mínima excedente.
- [x] Compilação automática OK e 259 testes passaram; sem navegador, migração ou publicação.

## Fotos e comprovantes — etapa 2
- [x] Criar backup permanente protegido e substituição atômica de um campo por vez.
- [x] Implementar execução manual em lotes de 20 registros, conferência de bytes/hash, deduplicação, fila pendente, retomada e caches.
- [x] Adicionar opção em Mais, contagem/tamanho, progresso, interrupção e resultados; 249 testes passaram e compilação automática OK, sem executar dados reais, navegador ou publicação.

## Fotos e comprovantes — etapa 1
- [x] Bucket privado e políticas por conta aprovada, sem migrar ou apagar arquivos antigos.
- [x] Novas gravações no Storage, cache por conta e compatibilidade com referências antigas em telas e PDFs.
- [x] Compilação automática OK e 231 testes passaram, incluindo Storage mockado, cache offline isolado e PDF com arquivos indisponíveis; sem navegador nem publicação.


## Dados do cliente no relatório para nota fiscal
- [x] Completar dados ausentes pelo cadastro ao enviar orçamento e abrir relatório salvo, com alternativa offline e preservação dos dados já congelados.
- [x] Incluir razão social, CNPJ, endereço completo e contatos cadastrados no PDF sem alterar cálculos ou pagamentos.
- [x] 221 testes passaram, incluindo emissão de PDF com CNPJ/endereço recuperados e dados simulados; compilação automática OK, sem publicar.

## Valores especiais por cliente e margens da etiqueta
- [x] Aplicar uma migração aditiva, selecionar tabela por cliente e preservar snapshots dos relatórios salvos.
- [x] Ajustar os três tamanhos de etiqueta e testar margem mínima de 8 mm, mantendo uma etiqueta por folha.
- [x] 207 testes passaram; verificação de tipos automática (execução manual reservada à plataforma), sem navegador nem publicação; alterações reunidas em um único commit.

## Quantidades do orçamento no relatório
- [x] Converter serviços completos em minutos, KM, diárias e valores; reparar relatórios antigos ao abrir pelo orçamento, preservando edições e pagamentos.
- [x] Adicionar serviço rápido Quilometragem com a tarifa vigente, sem mudar PDF, banco ou outras telas.
- [x] 197 testes passaram, lint sem erros e compilação OK; criação, reparo e reabertura conferidos em 390×844 com sessão autorizada e dados simulados, sem gravar registros reais ou publicar.

## Valor diário no Histórico
- [x] Mostrar total por apontamento com tarifas da data, horas, viagem, KM, refeições, despesas e peças vinculadas, reutilizando a soma do relatório sem alterar registros.
- [x] 184 testes passaram, lint sem erros e compilação OK; 12 apontamentos conferidos na conta atual em 390×844, com os mesmos valores ao voltar offline. Total de R$ 1.942,50 confirmado na prévia do relatório, sem salvar ou publicar. iPhone físico não disponível.

## Resumo do Início por período
- [x] Fazer horas, viagem, KM e saldo a receber seguirem o mês ou ano selecionado, com seletor compacto e gráfico correspondente; saldo por data final do atendimento, igual a Resumos.
- [x] 167 testes aprovados, lint sem erros e prévia sem erros; troca mês/ano e navegação entre períodos conferidas na conta atual, online/offline, em 390px, 320px e computador, sem alterar dados ou publicar. iPhone físico não disponível.

## Contas e papéis para venda
- [x] Preservar liberações e converter o administrador atual em proprietário; dono inicial automático e único em cópias novas.
- [x] Validar permissões no PostgreSQL sem ampliar acesso aos dados de outros usuários; atribuição inicial e alterações de gestão compartilham lock, com proprietário em registro único.
- [x] Atualizar Usuários e liberações com papéis, situações e ações permitidas; manter aprovação offline sem poderes administrativos locais.
- [x] 163 testes passaram, incluindo 12 testes PostgreSQL isolados; proprietário confirmado na conta atual e tela real conferida no tamanho do iPhone/computador, sem alterar terceiros ou publicar. iPhone físico não disponível.

## Abertura em modo avião
- [x] Reproduzir na versão publicada a falha de abrir endereço sem internet: o cache inicial tinha arquivos, mas nenhuma página de abertura.
- [x] Preparar a página inicial sem dados pessoais e usá-la como alternativa quando a conexão falhar, preservando autenticação, fila e registros por usuário.
- [ ] Validar a correção publicada e no iPhone após abrir online e fechar: depende de publicação autorizada e atualização no aparelho; nada publicado nesta correção.

## Idioma das respostas
- [x] Responder sempre em português do Brasil; preferência salva na memória do usuário.

## Máscara automática de CNPJ
- [x] Inserir os dois pontos, a barra e o traço sozinhos ao digitar o CNPJ em Clientes e em Dados da empresa.
- [x] Reformatar os CNPJs já cadastrados: 3 estavam sem máscara (FINGER, HENN, TODESCHINI) e ficaram no padrão XX.XXX.XXX/XXXX-XX.
- [x] 22 testes da máscara passaram (digitação, apagar separador, colar número longo, edição no meio) e compilação automática OK.
- [ ] Testar o campo no iPhone: o servidor de desenvolvimento do preview está entregando tela em branco em qualquer rota nova (inclusive /auth, sem login), então a conferência no navegador não foi possível; exige recarga dura do preview.

## Acesso por aprovação manual
- [x] Bloquear novas contas até aprovação com políticas restritivas nas 13 tabelas existentes; proprietário preservado e dados continuam isolados.
- [x] Criar Usuários e liberações em Mais, exclusivo do proprietário; funções validam papel administrativo e impedem bloquear proprietários.
- [x] 102 testes passaram, lint sem erros e compilação automática OK. Navegação autenticada e offline validada em 440×807; resposta pendente simulada redireciona sem mostrar navegação. Nenhum registro de cliente alterado e nada publicado.
- [ ] Validar liberação/bloqueio real de outra conta: existe somente a conta do proprietário, portanto nenhuma conta de terceiros foi alterada. Bloqueio offline só é reconhecido ao reconectar.

## Seleção de refeições em Apontar
- [x] Substituir diária por seleção independente de Almoço e Janta, incluindo ambos e nenhum.
- [x] Permitir janta avulsa no banco e nos cálculos, mantendo diárias antigas, snapshots e fluxo offline.
- [x] 95 testes passaram, compilação OK e lint sem erros; as quatro seleções verificadas no formulário autenticado em tamanho de iPhone, online/offline, sem salvar registros reais.

## Diárias em almoço e janta
- [x] Tela Valores com campos separados de Almoço e Janta; salvar grava meia = almoço e inteira = almoço + janta, sem mudar cálculos.
- [x] Relatório PDF e resumo da tela de relatório exibem Almoço (inteiras + meias) e Janta (inteiras), preservando o total; fallback para diárias se inconsistente.
- [x] Orçamento técnico com almoço 60 e janta 60; meia diária da vigência atual ajustada de 70 para 60 (inteira mantida em 120).
- [x] Testes de linhas de refeições e do orçamento técnico (17 testes nos arquivos de valores passaram).

## Lembretes no Painel
- [x] Retirar Total do mês e Recebidos no mês, mantendo indicadores de horas/KM e pagamentos.
- [x] Criar lembretes com descrição, data opcional, edição, conclusão e exclusão, com cache e sincronização por usuário.
- [x] Validar 81 testes, compilação automática e cadastro/edição/conclusão/reabertura/exclusão offline no Painel em 440x807, sem alterar dados reais; lint sem erros.

## Recebimentos avulsos
- [x] Criar tabela protegida por usuário e cadastro, edição e exclusão offline.
- [x] Adicionar folha de cadastro no Painel/Mais e lista com filtros.
- [x] Somar entradas independentes aos recebidos e gráficos, com detalhes separados por cliente, sem alterar saldos ou PDFs.
- [x] Validar 73 testes, lint sem erros, compilação automática e cadastro/edição/exclusão no tamanho do iPhone sem conexão; operações de teste ficaram apenas no navegador e foram descartadas, sem modificar registros reais.

## Robustez e desempenho das consultas

- [x] Compartilhar máscara/parse decimal, validar despesas e proteger totais contra valores não finitos; entradas verificadas no formulário autenticado online/offline sem salvar registros.
- [x] Paginar consultas completas de apontamentos, clientes, relatórios e peças; testar 2.500 registros por consulta, falha intermediária, ordenação determinística e timeout existente de peças.
- [x] Avaliar consultas leves de relatórios: não implementadas conforme alternativa autorizada; carregar detalhes só sob demanda impediria editar/gerar PDF offline de registros nunca abertos individualmente. Consultas e salvamentos continuam completos; testes confirmam preservação de snapshots e anexos online/offline.
- [x] Executar testes: 58 passaram; lint sem erros; compilação automática OK. Nenhuma publicação, arquivo gerenciado ou registro real alterado.
- [ ] Executar typecheck isolado: bloqueado pelas regras da plataforma, que reservam essa verificação ao processo automático.

## Qualidade de código

- [x] Limitar esperas de autenticação para impedir navegação presa em conexão lenta; validar saída de Relatórios para Painel com conexão normal e requisição travada, sem alterar registros. A causa específica no iPhone não foi reproduzida.

- [x] Configurar Vitest e cobrir horas, KM, pagamentos, numeração e cálculos financeiros/parcelas; 32 testes passaram, incluindo seis regressões de autenticação.
- [x] Criar CI para lint, typecheck e testes nos pushes para main e pull requests; lint sem erros, avisos de formatação legados não bloqueantes.
- [x] Separar cache, fila e sincronização offline e módulos PDF mantendo API e comportamento; gerar PDF e verificar navegação autenticada sem salvar registros.
- [x] Injetar versão do cache no build e revalidar assets estáticos em segundo plano; gerar worker no diretório público de saída do cliente. Compilação automática OK.
- [x] Atualizar documentação de desenvolvimento, ambiente e migrations.
- [ ] Confirmar abertura instalada em modo avião após atualização: depende da publicação e de teste no iPhone; o worker fica desativado na prévia por segurança.

## Segurança e robustez dos apontamentos

- [ ] Ignorar/remover rastreamento de .env: bloqueado porque .gitignore e .env são gerenciados pela plataforma.
- [x] Documentar variáveis de ambiente sem valores reais em .env.example.
- [x] Validar cálculos noturnos compartilhados e bloquear horários de trabalho iguais e odômetro regressivo no formulário, persistência offline e banco, sem modificar registros antigos.
- [x] Adicionar script typecheck; quatro testes passaram e formulário autenticado validou 23:00–01:00, bloqueio de horários iguais e funcionamento offline sem salvar registros. Compilação automática OK; verificação de tipos isolada não executada, pois é gerenciada pela plataforma.

- [x] Criar Catálogo de Peças simples com busca e cadastro offline.
- [x] Inspirar a apresentação do catálogo no Agenda Boa enviado, mantendo a identidade do CP TECHNIC.
- [x] Validar no iPhone e confirmar compilação sem erros.
- [x] Permitir selecionar peças e quantidades no Relatório.
- [x] Incluir peças abaixo das horas no PDF e somá-las ao total geral.
- [x] Validar a tela no iPhone e inspecionar visualmente o PDF gerado.
- [x] Separar no PDF os totais de peças, serviços e o total geral.
- [x] Orientar sobre travamentos do aplicativo/editor Lovable no iPhone, sem alterar o CP TECHNIC.
- [x] Reunir Clientes, Peças e Valores na nova tela Mais.
- [x] Salvar relatórios completos com peças e valores congelados, inclusive offline.
- [x] Criar histórico de relatórios por cliente com reabertura, PDF e exclusão.
- [x] Validar o fluxo no iPhone e confirmar compilação sem erros.
- [x] Permitir editar um relatório salvo e atualizar o mesmo documento offline.
- [x] Permitir apagar e substituir diretamente a quantidade de uma peça.
- [x] Validar a edição no tamanho de tela do iPhone.
- [x] Corrigir definitivamente a digitação da quantidade de peças no iPhone.
- [x] Permitir salvar apontamentos somente de viagem, sem horário de trabalho.
- [x] Melhorar a leitura e os filtros da lista de relatórios salvos no iPhone.
- [x] Reorganizar o Painel mensal com troca de mês, indicadores e composição do valor.
- [x] Adicionar recebimentos aos relatórios salvos com atualização offline.
- [x] Exibir status, filtros e registro de recebimento em folha inferior.
- [x] Mostrar o total a receber no Painel com acesso aos relatórios pendentes.
- [x] Gerar e compartilhar relatório e recibo em PDF no iPhone.
- [x] Validar o fluxo no tamanho do iPhone e confirmar compilação sem erros.
- [x] Criar Dados da Empresa com logo redimensionada e disponibilidade offline.
- [x] Padronizar cabeçalho e rodapé de relatório, recibo e orçamento em PDF.
- [x] Corrigir e validar valores por extenso nos casos solicitados.
- [x] Criar Orçamentos com itens, fotos, totais, status, duplicação e numeração anual.
- [x] Integrar Orçamentos ao catálogo, clientes, apontamentos, cache e fila offline.
- [x] Gerar, compartilhar e inspecionar visualmente um orçamento PDF de teste.
- [x] Validar todo o fluxo no tamanho do iPhone e confirmar compilação sem erros.
- [x] Compactar o relatório de serviço em A4 vertical, com quebra organizada quando precisar de mais páginas.
- [x] Incluir horas trabalhadas, horas de viagem, diária inteira e meia diária entre os itens disponíveis do orçamento.
- [x] Validar o novo PDF e o orçamento no iPhone e confirmar compilação sem erros.
- [x] Adicionar foto opcional ao cadastro de peças, com redução e funcionamento offline.
- [x] Exibir as fotos das peças no PDF e validar o resultado no iPhone.
- [x] Reorganizar somente o PDF do relatório em A4 paisagem, com horários separados, observação geral e valores lado a lado.
- [x] Validar o novo relatório no iPhone e confirmar compilação sem erros.
- [x] Mover a observação geral para Relatórios salvos, salvando o texto para o PDF final.
- [x] Corrigir a digitação da observação no iPhone com uma janela estável.
- [x] Adicionar despesas extras aos relatórios salvos, somadas ao total e exibidas no PDF.
- [x] Validar observação, despesas e PDF no tamanho de tela do iPhone.
- [x] Reorganizar e validar o PDF do relatório em uma folha A3 vertical, com linhas suaves.
- [x] Mover Valores dos serviços para a parte inferior esquerda, ao lado do resumo, liberando espaço para mais horários.
- [x] Atualizar o cabeçalho do relatório com o novo logo e os dados completos da empresa.
- [x] Alinhar os títulos numéricos com os campos de horas, viagem, KM e valores.
- [x] Adicionar número permanente e exclusivo no canto superior direito de cada relatório.
- [x] Adicionar múltiplos comprovantes às despesas extras, com câmera, galeria e uso offline.
- [x] Acrescentar páginas de anexos ao PDF sem alterar a primeira folha.
- [x] Manter todas as fotos exclusivamente em páginas adicionais, preservando o relatório atual.
- [x] Validar anexos no iPhone, PDFs com e sem comprovantes e compilação.
- [x] Permitir anexar comprovantes em PDF de até 5 MB às despesas.
- [x] Incluir todas as páginas de cada PDF ao final do relatório, começando em página exclusiva.
- [x] Adicionar seta de retorno nas telas secundárias e nos editores, com destinos previsíveis.
- [x] Validar a navegação de retorno no tamanho de tela do iPhone e confirmar compilação sem erros.
- [x] Manter o filtro de recebimentos escolhido ao sair e retornar aos Relatórios salvos.
- [x] Restaurar o cálculo original do orçamento comum.
- [x] Criar a opção Orçamento Horas com tarifas vigentes e PDF baseado na referência enviada.
- [x] Apresentar uma prévia do novo PDF antes da conclusão.

- [x] Corrigir a adição de peças no relatório e permitir limpar ou remover a escolha.
- [x] Validar o fluxo de peças no tamanho do iPhone e confirmar compilação sem erros.

- [x] Adicionar desconto livre aos relatórios salvos, refletindo no valor final e no PDF.
- [x] Validar desconto no iPhone, PDF e compilação.
- [x] Remover o espaço em branco no início da segunda folha do relatório, posicionando os valores no topo.
- [x] Vincular peças aos apontamentos com valores congelados e funcionamento offline, sem controle de estoque.
- [x] Modernizar Peças, Agenda, Valores, Apontamentos e Relatório com labels flutuantes e identidade CP TECHNIC.
- [x] Adicionar “Todos os clientes” e detalhamento financeiro consolidado ao Relatório.
- [x] Validar os fluxos no iPhone, preservar os PDFs e confirmar compilação sem erros.
- [x] Reformular visualmente Painel, Novo apontamento, Relatório, Histórico, Peças, Valores e Agenda conforme o app de referência, preservando funções e sem estoque.
- [x] Substituir também a barra inferior antiga pelo padrão flutuante da referência.
- [x] Levar automaticamente a foto cadastrada da peça para a seleção e o item do orçamento.
- [x] Exibir no PDF as fotos do catálogo também em orçamentos antigos vinculados às peças.
- [x] Adicionar status Pendente, Aguardando pagamento e Concluído aos relatórios salvos, com atualização offline.
- [x] Ocultar concluídos da lista normal e disponibilizá-los no filtro Concluídos.
- [x] Adicionar Aguardando confirmação e Concluído aos Orçamentos e permitir enviá-los uma única vez para Relatórios salvos.

## Melhoria de velocidade e funcionalidade

- [x] Corrigir navegação inválida e estados vazios/ações de relatórios.
- [x] Reduzir consultas e atualizações repetidas; carregar detalhes sob demanda.
- [x] Paginar listas crescentes e manter cache/offline compatível.
- [x] Adicionar rascunhos automáticos e proteção contra saída acidental.
- [x] Melhorar indicadores e detalhes da sincronização offline.
- [x] Integrar Agenda → Apontamento e Orçamento → Apontamento/Relatório.
- [x] Validar navegação, rascunhos, cache e desempenho no tamanho do iPhone; manter o recarregamento totalmente offline para teste no app instalado.
- [x] Substituir Agenda por Histórico e colocar Relatórios salvos na barra inferior.
- [x] Automatizar novas tentativas da fila offline com backoff, status de sincronização e painel para falhas persistentes.
- [x] Permitir abrir, consultar e salvar no modo avião após o token expirar, renovando e sincronizando ao reconectar.
- [x] Manter formulários flutuantes visíveis e roláveis acima do teclado do iPhone, inclusive em modo avião.
- [x] Selecionar horários do apontamento por rolagem, em intervalos de cinco minutos, e validar no iPhone e offline.
- [x] Mostrar valores a receber e recebidos no Painel, com filtro financeiro mensal ou anual e acesso à lista filtrada.
- [x] Adicionar total financeiro geral no Painel e uma tela detalhada de relatórios totais, recebidos e a receber.
- [x] Destacar os clientes nos relatórios totais com estados coloridos de Pago, Finalizado ou Pendente.
- [x] Mostrar o CNPJ cadastrado junto ao nome do cliente no PDF do relatório.
- [x] Ordenar relatórios salvos por situação, priorizando pendentes, e depois pela data de criação.
- [x] Explicar o ícone sem logo no iPhone e mostrar o motivo real quando salvar parcelas falhar.
- [x] Aba Resumos com total financeiro, resumos mensal/anual e gráficos (fora do Painel)
- [x] Previsão mensal de recebimentos de parcelas (tela própria, ligada em Resumos)
- [x] Ocultar recebimentos avulsos em Relatórios salvos, mostrando o bloco somente quando selecionado.
- [x] Explicar em Resumos e Relatórios totais o período coberto pelo total financeiro (datas, duração e quantidade de relatórios).
- [x] Apontamento em 2 etapas, Agenda → Apontamento, "Usar atendimento parecido", Painel com saudação/próximo atendimento e Histórico por dia.

## Barra inferior e Início
- [x] Tirar o botão grande "Novo apontamento" do Início e recolocar "Relatórios" na barra inferior (5 itens), com aviso de pagamentos urgentes no item Relatórios. Validado em 390×844; 141 testes passaram.
- [x] Tirar a Agenda da barra inferior (4 itens: Início, Histórico, Relatórios, Mais) e remover o cartão "Próximo atendimento" do Início; a Agenda continua acessível no menu Mais. Validado em 390×844; 141 testes passaram.

## Ícone do app na tela de início do iPhone
- [x] Conferido: o logo já está como ícone na versão publicada (apple-touch-icon e manifesto apontam para o logo CP TECHNIC). O iPhone guarda o ícone da época em que o app foi salvo; para atualizar, apagar o atalho da tela de início e adicionar de novo pelo Safari.

## Navegação rápida no iPhone
- [x] Corrigir incompatibilidades de tipos em pagamentos, consultas de peças, recibos e persistência; preservar observações na lista e testar caches completos.
- [ ] Verificação em memória por dez minutos, retomada imediata e revalidação sem bloquear.
- [ ] Listas leves, detalhes/fotos sob demanda e preservação dos caches completos.
- [ ] Ajustar pré-carregamento, persistência e imports de PDF; medir e testar sem publicar.

## Nova linguagem visual
- [x] Aplicar tokens e fontes locais, cabeçalhos, campos e folhas em todas as telas.
- [x] Reformular Início, barra flutuante e Mais sem remover controles ou navegação.
- [x] Conferir 147 testes, lint sem erros e prévia sem erros; navegação autenticada em 390×844, 320×812 e desktop, com teclado simulado, sem salvar registros. Nada publicado; iPhone físico não disponível.

## Etiqueta de envio em folha A4
- [x] Gerar o PDF sempre em folha A4 em pé, com várias etiquetas por folha e linhas de corte tracejadas finas.
- [x] Três tamanhos: Grande 10 × 14,8 cm (4 por folha), Média 10 × 7,4 cm (8 por folha, padrão) e Pequena 7 × 5,9 cm (15 por folha, com rótulos curtos e sem o e-mail do remetente).
- [x] Quantidade com botões − e +, aviso quando passa de uma folha e "Começar na posição" para aproveitar folha já usada; o último tamanho fica lembrado no aparelho.
- [x] Remetente completo (empresa, contato, endereço, bairro, cidade–UF · CEP, telefone e e-mail) e telefone do destinatário no mesmo formato, com aviso quando o endereço do remetente está vazio.
- [x] Texto reduzido progressivamente até caber (mínimo 6 pontos) sem cortar nada; conferido nos três tamanhos com o pior caso de endereço longo.
- [x] Prévia no iPhone (390×844): botão "Imprimir / Compartilhar PDF" fixo na parte de baixo, sempre visível, com o resto rolável; 183 testes passaram, lint e verificação de tipos sem erros e compilação OK. Nada publicado; iPhone físico não disponível.

## Etiqueta: uma só por folha
- [x] O PDF passou a trazer uma única etiqueta centralizada na folha A4, com linha tracejada de corte em volta; os três tamanhos continuam iguais e lembrados no aparelho.
- [x] Saiu a escolha de quantidade e "Começar na posição"; a prévia mostra "Uma etiqueta por folha A4" e o aviso de cortar na tracejada.
- [x] 181 testes passaram (incluindo a checagem de que só uma etiqueta é desenhada em cada tamanho), lint e verificação de tipos sem erros, compilação OK; prévia conferida em 390×844 com cliente real e as três folhas de exemplo vistas uma a uma. Nada publicado; iPhone físico e impressora não disponíveis.

## Atualização dos relatórios salvos
- [x] Atualização explícita com comparação, preços congelados ou atuais, peças sem duplicação e preservação dos recebimentos; testes sem navegador e sem publicação.
- [x] Gráfico de horas do Início agora empilha horas de viagem sobre as de trabalho, com legenda Trabalho/Viagem, nas escalas mês e ano.
- [x] Início: fim de semana apagado no gráfico, selo com viagem/km quando não há hora, nome da empresa em uma linha, número grande que se ajusta e folga no fim da página.

## Etapa 2 — proteção dos dados
- [x] Migração única aditiva: versões automáticas privadas em alterações relevantes e exclusões, com peças/itens preservados e sem bloquear exclusões.
- [x] Lixeira e restauração online com os mesmos IDs, filhos e referências ausentes anuladas; consultas invalidadas.
- [x] Versões dos relatórios com PDF identificado, confirmação de totais e aviso para concluído ou com pagamento.
- [x] Backup JSON completo com arquivos opcionais, análise por tabela, formato antigo e restauração somente de registros ausentes.
- [x] Testes PostgreSQL isolados e unitários criados antes das funções; 351 testes aprovados, typecheck e build verificados. Sem navegador, dados reais alterados ou publicação.
- [x] Visual novo, parte 1: tokens claro/escuro, aparência automática, início, menu e navegação
- [x] Visual novo, parte 2: apontamento, histórico, relatórios e controle financeiro; Início mostra o valor do mês escolhido

## Prévia e cópia original dos PDFs
- [x] Arquivos e script aplicados (ok); 385 testes aprovados, tipos e compilação sem erros. Compatibilidade do parâmetro logo preservada; sem publicar.

## Auditoria de 27/12
- [x] Aplicar arquivos, script e migração 0043 autorizada, com tipos e histórico gerados.
- [x] 403 testes aprovados em 55 arquivos; verificação automática de tipos sem erros e compilação concluída com código 0. Apenas a referência da Lixeira no script foi ajustada; sem publicar.

## Gestão de assistência técnica — consultas
- [x] Desempenho empresarial: competência, caixa, saldo, horas, evolução e ranking derivados dos dados salvos, sem escrita ou recálculo de relatórios.
- [x] Histórico técnico por máquina: pagador, local, série, atendimentos, peças, anexos sob demanda e relatórios relacionados; registros sem série permanecem separados.
- [ ] Próximas fases aguardam aprovação: cadastro explícito de máquinas, aceite manuscrito opcional por versão, cobranças dentro do app, descrição técnica estruturada/ditado do teclado, quilometragem assistida e validação física no iPhone; qualquer mudança de dados ou políticas será explicada antes de executar.
