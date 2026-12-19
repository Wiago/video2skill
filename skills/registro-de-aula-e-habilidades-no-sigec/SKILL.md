# Registro de aula e habilidades no SIGEC

> Skill gerada automaticamente pelo Video2Skill a partir de uma gravação de tela.
> **Revise cada etapa no editor antes de executar; validar é decisão humana explícita.** Versão 34.

## Descrição
Registrar a aula do dia no SIGEC e confirmar as habilidades efetivamente trabalhadas, marcando estratégias, avaliação e recursos aplicados.

## Objetivo
Registrar a aula do dia no SIGEC e confirmar as habilidades efetivamente trabalhadas, marcando estratégias, avaliação e recursos aplicados.
Sistema identificado: SIGEC (SGE Bravo) — Sala Virtual / Registro de Aula.

## Quando utilizar
Utilize esta Skill para executar o mesmo processo, com parâmetros diferentes, no sistema "SIGEC (SGE Bravo) — Sala Virtual / Registro de Aula".

## Pré-requisitos
- Login válido no SIGEC (a senha não é registrada nem usada pela Skill)
- Ano letivo e instituição selecionáveis na Sala Virtual
- Planejamento da aula criado (componente curricular, período, nº de aulas, data início/fim)
- Turma definida (ex.: EFAI4AM - A)

## Sistemas envolvidos
- SIGEC (SGE Bravo)

## Parâmetros de entrada
- `ano_letivo` (obrigatório) — Ano letivo na Sala Virtual (ex.: 2026)
- `instituicao` (obrigatório) — Instituição de ensino (ex.: ESCOLA MUNICIPAL PROFESSORA CREMILDA MARIA SANTANA DE OLIVEIRA)
- `turma` (obrigatório) — Turma (ex.: EFAI4AM - A)
- `disciplina` (obrigatório) — Disciplina/habilidade (ex.: Língua Portuguesa)
- `periodo` (obrigatório) — Período (ex.: 2º Trimestre)
- `dia_aula` (obrigatório) — Dia letivo no calendário (ex.: 12/08/2026)
- `habilidades_codigos` (obrigatório) — Códigos das habilidades aplicadas, separados por vírgula (ex.: EF15LP04SA, EF15LP05SA, EF15LP06SA)
- `estrategias_metodologicas` (opcional) — Estratégias aplicadas, separadas por vírgula (ex.: Exposição Dialogada, Descrição de conteúdo no quadro, Exercícios de Fixação)
- `avaliacao` (opcional) — Tipo de avaliação aplicada (ex.: Avaliação Somativa)
- `recursos_didaticos` (opcional) — Recursos didáticos usados, separados por vírgula (ex.: Livro Didático, Material Impresso)
- `observacoes` (opcional) — Observações do professor (opcional; no vídeo foi deixado vazio)
Não preencha dados fictícios em produção: informe valores reais a cada execução.

## Instruções passo a passo
### 1. Selecionar "Professor(a)" (se a tela aparecer)
- **Timestamp:** 0s – 4s
- **Ação observada:** SALA VIRTUAL inicial: "Selecione uma das opções abaixo para organizarmos seu ambiente de trabalho" com cartão Professor(a)
- **Elemento:** Cartão Professor(a)
- **Dados de entrada:** —
- **Resultado esperado:** Ambiente do professor com Ano letivo/Instituição
- **Resultado observado:** Tela de seleção de ano letivo e instituição
- **Confiança da IA:** 0.85

### 2. Na Sala Virtual, selecionar ano letivo e instituição e clicar em ACESSAR
- **Timestamp:** 0s – 8s
- **Ação observada:** Após o login, cliques em "Professor(a)", botão "ACESSAR" e link "Acessar" (AreaDocente)
- **Elemento:** Selects Ano letivo e Instituição; botão ACESSAR
- **Dados de entrada:** ano_letivo, instituicao
- **Resultado esperado:** Após carregar, selecionar Ano letivo e Instituição e clicar ACESSAR para entrar na página da escola/turma
- **Resultado observado:** Página da turma EFAI4AM - A é exibida
- **Confiança da IA:** 0.85

### 3. Clicar em Acessar na turma EFAI4AM (até a tela Registro de Aula)
- **Timestamp:** 8s – 14s
- **Ação observada:** SALA VIRTUAL > Minhas turmas: link "Acessar" (tag <a>, role link) da linha EFAI4AM — evidências step-02/step-03 do teste confirmam que botão não é encontrado, link é
- **Elemento:** Botão Acessar da linha da turma
- **Dados de entrada:** turma
- **Resultado esperado:** Tela Registro de Aula com abas PLANEJAMENTO e REGISTRO
- **Resultado observado:** Página Registro de Aula exibida, aba PLANEJAMENTO ativa
- **Confiança da IA:** 0.90

### 4. Clicar em DOCR v2 (se a página transitória da turma aparecer)
- **Timestamp:** 14s – 18s
- **Ação observada:** Na página da turma (Escola/EFAI4AM-A), o atalho "DOCR v2" leva ao RegistroDocrV2; em algumas sessões o sistema avança direto ao Registro de Aula sem exigir o clique
- **Elemento:** Texto DOCR v2
- **Dados de entrada:** —
- **Resultado esperado:** RegistroDocrV2 com abas PLANEJAMENTO e REGISTRO
- **Resultado observado:** Tela Turma / Registro de Aula com abas PLANEJAMENTO e REGISTRO
- **Confiança da IA:** 0.80

### 5. Clicar na aba REGISTRO (Turma / Registro de Aula)
- **Timestamp:** 18s – 22s
- **Ação observada:** Na tela Registro de Aula, abas PLANEJAMENTO (ativa, com CONFIGURAÇÃO DA AULA) e REGISTRO; clique no link REGISTRO abre o REGISTRO DIÁRIO DE AULA (eventos DOM da gravação assistida)
- **Elemento:** Link REGISTRO
- **Dados de entrada:** —
- **Resultado esperado:** Painel REGISTRO DIÁRIO DE AULA com selects Disciplina e Período
- **Resultado observado:** Painel Registro Diário de Aula exibido
- **Confiança da IA:** 0.90

### 6. Selecionar a Disciplina e aguardar o carregamento
- **Timestamp:** 18s – 24s
- **Ação observada:** Cursor sobre a aba REGISTRO ao lado de PLANEJAMENTO; painel CONFIGURAÇÃO DA AULA visível
- **Elemento:** Aba REGISTRO
- **Dados de entrada:** disciplina
- **Resultado esperado:** Disciplina selecionada; aguardar a página terminar de carregar antes do Período
- **Resultado observado:** Painel REGISTRO DIÁRIO DE AULA com selects Disciplina e Período
- **Confiança da IA:** 0.90

### 7. Selecionar o Período
- **Timestamp:** 27s – 30s
- **Ação observada:** Select PERÍODO com opções 1º/2º/3º Trimestre (valor 2 observado na gravação assistida); sistema busca o planejamento ("Buscando planejamento...")
- **Elemento:** Select Período
- **Dados de entrada:** periodo
- **Resultado esperado:** Período selecionado e calendário de dias letivos carregado
- **Resultado observado:** Calendário DIA DA AULA exibido com dias destacados
- **Confiança da IA:** 0.85

### 8. Selecionar Disciplina e Período e aguardar o planejamento carregar
- **Timestamp:** 24s – 30s
- **Ação observada:** Select DISCIPLINA com valor de opção 1077 (Língua Portuguesa) e select PERÍODO com valor 2 (2º Trimestre); sistema busca o planejamento
- **Elemento:** Selects Disciplina e Período
- **Dados de entrada:** disciplina, periodo
- **Resultado esperado:** Sistema busca o planejamento e libera o calendário de dias letivos
- **Resultado observado:** Seção DIA DA AULA com calendário de Agosto/2026
- **Confiança da IA:** 0.85

### 9. Selecionar no calendário um dia em destaque (dia planejado da disciplina)
- **Timestamp:** 30s – 38s
- **Ação observada:** Calendário DIA DA AULA: dias disponíveis/planejados em azul-claro (#E0F2FE); dias já registrados em verde-claro (#DCFCE7) com ponto indicador — ex. agosto/2026: registrados 11 e 12; disponíveis 4, 5, 18, 19, 25 e 26
- **Elemento:** Calendário DIA DA AULA
- **Dados de entrada:** dia_aula
- **Resultado esperado:** Selecionar um dia azul ainda não registrado (nunca um dia verde)
- **Resultado observado:** Tabela HABILIDADES PREVISTAS — CONFIRMAR APLICAÇÃO é exibida
- **Confiança da IA:** 0.85

### 10. Selecionar 3 habilidades do dia (códigos distintos), coerentes entre si
- **Timestamp:** 38s – 54s
- **Ação observada:** Três checkboxes de habilidades marcados (inputs na tabela Código/Descrição/Aplicada, sem label acessível capturado)
- **Elemento:** Checkbox da coluna Aplicada, na mesma linha do código da habilidade
- **Dados de entrada:** habilidades_codigos
- **Resultado esperado:** Exatamente 3 habilidades marcadas no dia, formando uma cadeia lógica (ex.: produção de texto → produção, edição e reescrita); ao longo do trimestre, todas as habilidades são utilizadas seguindo essa lógica
- **Resultado observado:** Três habilidades marcadas em verde na lista
- **Confiança da IA:** 0.85 — **necessita revisão humana**

### 11. Selecionar estratégias metodológicas de forma arbitrária (sem padrão de uso)
- **Timestamp:** 54s – 56s
- **Ação observada:** Marcados nesta gravação: Exposição Dialogada e Leitura de texto coletiva (arbitrários, sem padrão)
- **Elemento:** Checkboxes de Estratégia Metodológica
- **Dados de entrada:** estrategias_metodologicas
- **Resultado esperado:** Qualquer subconjunto de estratégias pode ser marcado; não há padrão nem obrigação de repetir de uma a duas por dia
- **Resultado observado:** Três estratégias marcadas
- **Confiança da IA:** 0.80

### 12. Selecionar o tipo de Avaliação de forma arbitrária (sem padrão de uso)
- **Timestamp:** 56s – 58s
- **Ação observada:** Clicar no texto do tipo de avaliação escolhido no parâmetro avaliacao (ex.: "Avaliação Formativa – através da observação continua...", vista na gravação assistida; "Avaliação Somativa" no vídeo)
- **Elemento:** Checkbox de Avaliação
- **Dados de entrada:** avaliacao
- **Resultado esperado:** Qualquer tipo de avaliação pode ser marcado; sem padrão entre os dias (igual às etapas 7 e 9)
- **Resultado observado:** Avaliação Somativa marcada
- **Confiança da IA:** 0.80

### 13. Selecionar recursos didáticos de forma arbitrária (sem padrão de uso)
- **Timestamp:** 58s – 62s
- **Ação observada:** Marcados nesta gravação: Livro Didático e Material Impresso (arbitrários, sem padrão)
- **Elemento:** Labels dos recursos (clicar no texto marca o checkbox ao lado — eventos da gravação assistida)
- **Dados de entrada:** recursos_didaticos
- **Resultado esperado:** Qualquer subconjunto de recursos pode ser marcado; não há padrão nem obrigação de repetir de uma a duas por dia
- **Resultado observado:** Livro Didático e Material Impresso marcados
- **Confiança da IA:** 0.60

### 14. Observações do Professor (opcional — deixado vazio no vídeo)
- **Timestamp:** 62s – 64s
- **Ação observada:** Área "Digite suas observações aqui." com 0 caracteres
- **Elemento:** Textarea Observações do Professor
- **Dados de entrada:** observacoes
- **Resultado esperado:** Observação registrada quando informada
- **Resultado observado:** Campo vazio (0 caracteres); salvamento prossegue — regra confirmada pelo usuário: observações podem ficar vazias
- **Confiança da IA:** 0.95

### 15. Salvar o registro e aguardar a confirmação
- **Timestamp:** 64s – 66s
- **Ação observada:** Botão azul de salvar exibe "Salvando..." e canto superior direito mostra o aviso verde
- **Elemento:** Botão Salvar
- **Dados de entrada:** —
- **Resultado esperado:** Mensagem "Registro salvo com sucesso!"
- **Resultado observado:** Aviso verde "Registro salvo com sucesso!" exibido
- **Confiança da IA:** 0.95

### 16. Voltar ao calendário pelo botão "Outro Dia"
- **Timestamp:** 66s – 73s
- **Ação observada:** Após salvar, clicar em "Outro Dia" (`← Outro Dia`) para retornar ao calendário DIA DA AULA
- **Elemento:** Botão Outro Dia (retorno) e calendário DIA DA AULA
- **Dados de entrada:** —
- **Resultado esperado:** Calendário exibido com os dias verdes (registrados) e azuis (disponíveis)
- **Resultado observado:** Retorno ao calendário confirmado no teste (etapa final)
- **Confiança da IA:** 0.85 — **necessita revisão humana**

### 17. Selecionar o próximo dia azul disponível no calendário
- **Timestamp:** 70s – 73s
- **Ação observada:** No calendário, clicar o primeiro dia com fundo azul-claro (#E0F2FE) ainda não registrado (verde #DCFCE7 = já registrado)
- **Elemento:** Célula do próximo dia destacado (#E0F2FE)
- **Dados de entrada:** dia_aula
- **Resultado esperado:** Próximo dia disponível selecionado, com suas habilidades previstas carregadas
- **Resultado observado:** Dia selecionado e lista de habilidades do dia exibida
- **Confiança da IA:** 0.80

## Regras de negócio
- Cada disciplina tem dias específicos de inserção, que ficam em destaque no calendário (dias planejados); registrar somente nesses dias.
- Realizar os registros de todas as disciplinas, exceto Educação Física.
- Só é possível registrar após selecionar disciplina e período (o sistema busca o planejamento correspondente).
- Marcar as habilidades efetivamente trabalhadas; ao fim do trimestre, todas as habilidades precisam ter sido clicadas para o sistema ficar ok.
- Selecionar 3 habilidades por dia (códigos distintos), coerentes entre si — ex.: uma habilidade de produção de texto envolve produção, edição e reescrita, seguindo essa lógica; até o fim do trimestre, todas as habilidades devem ser utilizadas seguindo essa lógica de encadeamento.
- O campo de observações do professor pode ficar vazio.
- O registro só está concluído quando aparece a confirmação "Registro salvo com sucesso!".
- O botão "Outro Dia" permite repetir o registro para o próximo dia letivo.
- Estratégias metodológicas (etapa 7), tipo de avaliação (etapa 8) e recursos didáticos (etapa 9): seleção arbitrária, sem padrão de uso — variam livremente entre os dias.
- Cobertura anual por disciplina: preencher todos os dias disponíveis (azuis) a partir de 12/08/2026 até o fim do ano letivo, em sequência; ao concluir uma disciplina, repetir o mesmo ciclo nas demais (exceto Educação Física).

## Validações
- Ambiente do professor com Ano letivo/Instituição
- Após carregar, selecionar Ano letivo e Instituição e clicar ACESSAR para entrar na página da escola/turma
- Tela Registro de Aula com abas PLANEJAMENTO e REGISTRO
- RegistroDocrV2 com abas PLANEJAMENTO e REGISTRO
- Painel REGISTRO DIÁRIO DE AULA com selects Disciplina e Período
- Disciplina selecionada; aguardar a página terminar de carregar antes do Período
- Período selecionado e calendário de dias letivos carregado
- Sistema busca o planejamento e libera o calendário de dias letivos
- Selecionar um dia azul ainda não registrado (nunca um dia verde)
- Exatamente 3 habilidades marcadas no dia, formando uma cadeia lógica (ex.: produção de texto → produção, edição e reescrita); ao longo do trimestre, todas as habilidades são utilizadas seguindo essa lógica
- Qualquer subconjunto de estratégias pode ser marcado; não há padrão nem obrigação de repetir de uma a duas por dia
- Qualquer tipo de avaliação pode ser marcado; sem padrão entre os dias (igual às etapas 7 e 9)
- Qualquer subconjunto de recursos pode ser marcado; não há padrão nem obrigação de repetir de uma a duas por dia
- Observação registrada quando informada
- Mensagem "Registro salvo com sucesso!"
- Calendário exibido com os dias verdes (registrados) e azuis (disponíveis)
- Próximo dia disponível selecionado, com suas habilidades previstas carregadas

## Tratamento de erros
- "Nenhum dia disponível" no calendário quando o período não tem dias letivos planejados.
- "Selecione disciplina e período para continuar" quando os selects estão vazios.
- Salvar sem resposta: conferir se disciplina/período/dia estão selecionados antes de repetir.
- Selecionar dia não destacado no calendário: provavelmente sem planejamento para a disciplina naquele dia.
Se uma etapa falhar, interrompa, registre screenshot e mensagem observada, e solicite revisão humana. Não prossiga com dados presumidos.

## Critérios de sucesso
- Registro de aula salvo, com a mensagem "Registro salvo com sucesso!" exibida na tela.
- Todas as etapas aprovadas pelo usuário no editor.
