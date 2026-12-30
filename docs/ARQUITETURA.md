# Como explicar o Gestão de Territórios

Este guia apresenta o projeto da interface até o banco de dados. Leia junto com os arquivos indicados e adapte a explicação às decisões que você confirmar no código.

## 1. O caminho de uma ação

```mermaid
sequenceDiagram
  actor Admin as Administrador
  participant React as Interface React
  participant Auth as Supabase Auth
  participant API as API do Supabase
  participant DB as PostgreSQL + RLS
  Admin->>React: Preenche uma ação (ex.: nova designação)
  React->>Auth: Obtém a sessão e o token de acesso
  React->>API: Consulta ou grava via supabase-js
  API->>DB: Executa SQL respeitando políticas RLS
  DB-->>API: Retorna somente linhas autorizadas
  API-->>React: Dados ou erro
  React-->>Admin: Atualiza a tela e mostra o resultado
```

O frontend não conecta com uma senha de administrador do banco. A biblioteca `@supabase/supabase-js` envia a chave pública e, depois do login, a sessão da pessoa. O banco avalia a identidade e as políticas de acesso.

## 2. Frontend

- **React** divide a tela em componentes e páginas, mantendo estados locais (formulários, carregamento, filtros e avisos).
- **TypeScript** descreve os formatos de dados e detecta inconsistências durante o desenvolvimento. Os `type` e `interface` nos arquivos TSX documentam os objetos que a interface espera.
- **Vite** fornece o servidor de desenvolvimento e monta os arquivos otimizados da versão publicada. `src/main.tsx` é o ponto de entrada.
- **CSS** organiza a identidade visual e as adaptações para tamanhos de tela. A navegação e os dados da página ficam separados de boa parte da apresentação.
- `AdminGate.tsx` faz a autenticação, escolhe a congregação e só mostra o sistema depois de conferir a autorização.
- `App.tsx` mantém o layout, menu e painel. As telas específicas estão nos arquivos `*Page.tsx`.
- `ExcelJS` gera `.xlsx` no navegador. O botão do WhatsApp abre `wa.me` com texto pronto para a pessoa revisar e enviar.

Uma interação típica é controlada: o componente lê valores do formulário, valida o básico, chama Supabase, trata erro/sucesso e atualiza o estado visual. Recarregar a página não torna uma gravação bem-sucedida; o retorno do Supabase é que informa o resultado.

## 3. Backend como serviço

O projeto usa Supabase como backend gerenciado:

1. **Auth** guarda contas, senha e sessão. Senhas não ficam na tabela `people`.
2. **PostgreSQL** armazena as congregações e os registros do domínio.
3. **PostgREST**, acessado pelo SDK, converte operações autorizadas em chamadas à API.
4. **RLS** (Row Level Security) verifica cada linha no banco conforme o usuário autenticado.
5. **Edge Function** é código executado no servidor para um webhook opcional. Tokens dessa integração ficariam como segredos de função, nunca no navegador.

O arquivo `src/lib/supabase.ts` é a fronteira de configuração do cliente. O prefixo `VITE_` significa que o valor é incorporado ao código que roda no navegador; por isso só deve conter URL e chave pública.

## 4. Entidades e relacionamentos

- `congregations`: locatários/organizações e preferências como quantidade de territórios.
- `platform_admins`: contas que administram a plataforma inteira.
- `congregation_memberships`: associação entre conta Auth e congregação; guarda nome, telefone, papel, estado do pedido e quem decidiu.
- `people`: pessoas cadastradas na congregação e, quando aplicável, vínculo com uma conta Auth.
- `territories`: número, descrição e estado atual do território. `archived_at` permite arquivar preservando histórico.
- `assignments`: eventos de designação; ligam pessoa e território e registram horário e local de saída.
- `completions`: eventos de conclusão; guardam pessoa, território, data e campos de origem de mensagem.
- `webhook_events`: estrutura de eventos de integração do servidor.

Cada dado operacional tem `congregation_id`. Chaves estrangeiras relacionam designações/conclusões a pessoas e territórios da mesma congregação. O banco também usa índices para consultas frequentes por congregação, nome/número e data.

## 5. Login, papéis e isolamento

1. A pessoa cria uma conta por e-mail e senha com Supabase Auth.
2. Escolhe cidade e congregação, e solicita acesso.
3. A solicitação fica pendente em `congregation_memberships`.
4. Um administrador daquela congregação aprova ou nega. A aprovação concede papel `admin` naquela congregação.
5. A administradora geral pode cadastrar uma congregação sem UID ou conta de administrador. Depois, a primeira pessoa cria a conta, seleciona essa congregação e pede acesso. A administradora geral seleciona a congregação e aprova a solicitação como administradora.

O estado do botão na interface melhora a experiência, mas não protege o banco. As políticas RLS e as funções SQL como `is_platform_admin()` e `is_congregation_admin(uuid)` fazem a decisão real. Um administrador de uma congregação não deve obter acesso a linhas de outra congregação.

## 6. Fluxos de negócio

### Designar território

O administrador seleciona uma pessoa, território, saída e data/hora. O frontend grava uma linha em `assignments` e mostra a informação. O território continua vinculado à pessoa dirigente até a conclusão, segundo as regras de negócio da aplicação.

### Registrar conclusão

Uma conclusão grava a pessoa, o território e a data em `completions`; o painel e os relatórios usam esses registros. O histórico é uma sequência de eventos, não apenas um contador.

### Ajustar a quantidade de territórios

As configurações chamam a função PostgreSQL `set_congregation_territory_count`. Ao reduzir o número, territórios elegíveis são arquivados para manter histórico e referências. Ao aumentar, os números disponíveis podem ser reativados/criados conforme a função do banco.

### Gerar relatório

O usuário escolhe datas, o frontend busca as conclusões permitidas no período, monta planilha Excel e inicia o download no navegador. Dados de outra congregação não devem retornar por causa do filtro de aplicação e das políticas RLS.

## 7. Migrações e evolução do banco

Uma migração é SQL versionado que leva um banco de um estado conhecido a outro. Os nomes ajudam a executar em ordem. Antes de aplicar em produção, leia o conteúdo, confira dependências, faça backup e valide em uma instância de desenvolvimento. `CREATE TABLE IF NOT EXISTS` por si só não prova que colunas e regras existentes são compatíveis.

As migrações originais do sistema ampliam tabelas de uma instalação que já existia. A migração multi-congregação adiciona as entidades de organização, adiciona `congregation_id`, preenche os registros legados e cria as regras de escopo. Uma migração posterior adiciona a criação de congregações antes da conta do primeiro administrador. Nunca copie a migração da instância original sem entender as linhas de dados de exemplo e preparar o administrador geral da sua instalação.

## 8. Exercício para apresentar

Abra `src/AssignmentsPage.tsx`, localize o envio de designação e acompanhe: estado do formulário → validação → chamada `supabase.from('assignments')` → resposta → atualização visual. Depois localize uma política SQL correspondente e explique por que a interface sozinha não garante isolamento.

Perguntas que vale saber responder:

1. Por que uma chave pública Supabase pode aparecer no frontend, mas `service_role` não?
2. Qual é a diferença entre autenticar uma conta e autorizar essa conta em uma congregação?
3. Em qual camada a separação dos dados é garantida?
4. Por que arquivar território pode ser melhor do que apagar?
5. Quais riscos existem ao executar SQL em produção e como você os reduz?
6. O que muda se a API/DB estiver fora do ar? Como a interface mostra o erro?

Respostas resumidas: a chave pública identifica o projeto e é limitada por RLS; autenticação confirma quem é a conta, autorização define o que pode fazer; a camada de segurança é RLS no banco; arquivar preserva referências e histórico; revisar migração, backup e testar em ambiente separado reduz risco; a interface deve mostrar erro e permitir nova tentativa sem inventar sucesso.
