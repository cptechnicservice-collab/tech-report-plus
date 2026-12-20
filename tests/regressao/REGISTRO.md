# Registro de regressões

Toda correção de bug começa por um teste em `tests/regressao/AAAA-MM-DD-<slug>.test.ts` que reproduz o sintoma e falha antes da correção. Depois da menor correção possível, o teste deve passar junto com toda a suíte, o typecheck e o build. Nunca apague, pule ou enfraqueça um teste de regressão: se ele voltar a falhar, corrija o código. Os registros retroativos abaixo documentam testes adicionados depois das correções; casos exclusivamente visuais ficam marcados como “sem teste automatizado”.

| Data | Sintoma | Causa | Arquivos | Teste |
| --- | --- | --- | --- | --- |
| 2026-12-20 | Rascunho antigo podia trocar os valores especiais do cliente pela tabela padrão ao editar um apontamento. | A escolha restaurada do rascunho tinha precedência sobre a escolha já salva no apontamento. | `src/components/ApontamentoForm.tsx` | `2026-12-20-rascunho-valores-cliente.test.ts` |
| 2026-12-20 | Etiquetas podiam ficar sem a margem mínima segura na folha A4. | Os tamanhos das etiquetas não garantiam 8 mm em todas as bordas e na grade. | `src/lib/etiqueta.ts` | `2026-12-20-margens-etiqueta-a4.test.ts` |
| 2026-12-20 | Horário de trabalho até 00:00 podia ser tratado como ausente em vez de meia-noite. | O horário final precisava ser convertido para zero minuto e a duração precisava considerar a virada do dia. | `src/lib/apontamentos.ts` | `2026-12-20-horario-ate-meia-noite.test.ts` |
| 2026-12-20 | Os campos De/Até estouravam a largura em telas estreitas. | A grade e os campos de data não limitavam a largura mínima dos filhos. | `src/routes/_authenticated/relatorio.tsx` | Sem teste automatizado — exige conferência visual em tela estreita. |
