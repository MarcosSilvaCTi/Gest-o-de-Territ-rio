# Gestão de Territórios

Sistema web para administrar congregações, pessoas, territórios, saídas de campo, conclusões e relatórios. A aplicação usa React, TypeScript, Vite e Supabase. Uma única instalação pode atender várias congregações; o Supabase separa os dados por congregação.

## Visão rápida da arquitetura

```mermaid
flowchart LR
  U[Administrador no navegador] --> UI[React + TypeScript]
  UI --> V[Vite: desenvolvimento e empacotamento]
  UI --> AUTH[Supabase Auth: contas e sessão]
  UI --> SDK[supabase-js: consultas pela API]
  SDK --> PG[(PostgreSQL no Supabase)]
  PG --> RLS[Row Level Security: isolamento por congregação]
  UI --> XLSX[ExcelJS: relatórios .xlsx]
  UI --> WA[wa.me: mensagem pronta para compartilhar]
```

O navegador usa somente a chave pública `anon`/`publishable`. A segurança dos dados depende das políticas RLS no banco; esconder botões no frontend não é uma barreira de segurança.

## Pastas principais

| Caminho | Responsabilidade |
| --- | --- |
| `src/main.tsx` | Ponto de entrada: monta React, `AdminGate` e `App`. |
| `src/AdminGate.tsx` | Login, criação/recuperação de conta, seleção de congregação e verificação de autorização. |
| `src/App.tsx` | Layout, menu lateral, painel, navegação e indicadores. |
| `src/PeoplePage.tsx` | Cadastro e manutenção de pessoas. |
| `src/TerritoriesPage.tsx` | Lista, estado e conclusões dos territórios. |
| `src/AssignmentsPage.tsx` | Saídas, designações, busca, exportação e compartilhamento. |
| `src/ReportsPage.tsx` | Relatórios e exportação por período. |
| `src/SettingsPage.tsx` | Aprovação de administradores, dados da congregação e quantidade de territórios. |
| `src/lib/supabase.ts` | Cria o cliente Supabase usando as variáveis `VITE_*`. |
| `supabase/migrations/` | Alterações versionadas no esquema e nas regras de acesso. |

## Modelo de dados e acesso

`auth.users` guarda contas e autenticação. `congregations` representa cada organização. `congregation_memberships` liga uma conta a uma congregação e registra papel e estado do pedido. `platform_admins` guarda quem administra a plataforma inteira. As tabelas de negócio (`people`, `territories`, `assignments`, `completions` e `webhook_events`) têm `congregation_id`.

```mermaid
erDiagram
  CONGREGATIONS ||--o{ CONGREGATION_MEMBERSHIPS : autoriza
  AUTH_USERS ||--o{ CONGREGATION_MEMBERSHIPS : solicita
  CONGREGATIONS ||--o{ PEOPLE : possui
  CONGREGATIONS ||--o{ TERRITORIES : possui
  CONGREGATIONS ||--o{ ASSIGNMENTS : possui
  CONGREGATIONS ||--o{ COMPLETIONS : possui
  PEOPLE ||--o{ ASSIGNMENTS : dirige
  TERRITORIES ||--o{ ASSIGNMENTS : recebe
  PEOPLE ||--o{ COMPLETIONS : informa
  TERRITORIES ||--o{ COMPLETIONS : conclui
```

O administrador geral pode cadastrar a congregação antes de existir a conta do primeiro administrador. Depois, a pessoa cria a conta, escolhe a congregação e pede acesso; o administrador geral entra nessa congregação e aprova o pedido. Os administradores seguintes também entram pelo fluxo de solicitação e aprovação.

RLS (Row Level Security) aplica a autorização no PostgreSQL em cada consulta. As políticas verificam se a sessão é administradora da congregação indicada no registro. As chaves e variáveis do frontend não substituem essa verificação.

## Preparar um Supabase novo

1. Crie um projeto Supabase e ative o provedor de e-mail em **Authentication → Providers**.
2. Se o projeto estiver vazio, revise e execute `supabase/setup/initial_schema.sql` para criar as cinco tabelas-base. Esse arquivo é opcional e deve ser usado somente em um banco novo. As migrações são incrementais em cima das tabelas-base; não as recriam. Para a instância original, as tabelas já existem. Confira colunas e políticas antes de aplicar SQL em outro banco.
3. No SQL Editor, revise e execute as migrações de `supabase/migrations` na ordem do nome. A migração multi-congregação inclui uma congregação de exemplo em Fortaleza para receber registros legados; ajuste a semente para o seu cenário antes de aplicar num banco com dados existentes. Ela não inclui UID de administrador específico.
4. Crie a conta que será administradora geral em **Authentication → Users**. Depois rode, substituindo pelo UID da sua própria conta:

```sql
insert into public.platform_admins (user_id)
values ('COLE-AQUI-O-UID-DA-SUA-CONTA'::uuid)
on conflict (user_id) do nothing;
```

5. Configure a URL do site e os endereços de redirecionamento de autenticação no Supabase para `http://localhost:5173` durante desenvolvimento e para o domínio publicado em produção.

**Não execute uma migração de produção sem revisar o SQL e fazer backup.** Nunca apague as tabelas existentes para instalar este código.

## Executar localmente

Requisitos: Node.js 20.19+ ou 22.12+ e pnpm.

```bash
pnpm install
```

Copie `.env.example` para `.env.local`, depois informe os dados públicos do seu próprio projeto Supabase:

```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-publica-anon-ou-publishable
```

Inicie e abra o endereço mostrado no terminal:

```bash
pnpm dev
```

Para gerar a versão de produção local:

```bash
pnpm build
pnpm preview
```

Nunca coloque `service_role`, `secret`, senha de banco ou token de servidor em arquivo `.env` usado pelo frontend, em variável com prefixo `VITE_`, ou no GitHub. O `.gitignore` ignora `.env.local` e outros arquivos locais; mantenha `.env.example` com valores fictícios.

## Publicar sua própria instância

Publique o repositório em uma conta GitHub sua e importe-o no serviço de hospedagem escolhido. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` como variáveis de ambiente da hospedagem e configure a URL de retorno de autenticação no Supabase. Não publique as credenciais do projeto original.

## Limites conhecidos

- O botão do WhatsApp abre uma mensagem pré-preenchida via `wa.me`; não envia mensagens sozinho nem integra a API oficial da Meta.
- A função em `supabase/functions/whatsapp-webhook` é um exemplo de servidor e requer configuração própria de provedores e segredos antes de uso.
- A lista de municípios do Ceará vem da API pública do IBGE.
- A exportação Excel é criada no navegador com ExcelJS.

## Apresentação acadêmica

Veja [docs/ARQUITETURA.md](docs/ARQUITETURA.md) para explicar cada camada, tabelas, autenticação, segurança e fluxos. [docs/ROTEIRO_DE_APRESENTACAO.md](docs/ROTEIRO_DE_APRESENTACAO.md) traz um roteiro curto para apresentação e perguntas comuns.

Para uma demonstração prática tela a tela, use [docs/DEMONSTRACAO_DO_SISTEMA.md](docs/DEMONSTRACAO_DO_SISTEMA.md).

## GitHub e licença

Antes de enviar, confira os arquivos preparados e confirme que `.env.local`, `node_modules`, `dist` e `.vercel` não serão incluídos. Este repositório não possui licença escolhida. Um projeto público sem licença não declara permissão ampla para outras pessoas reutilizarem o código; escolha a licença que deseja antes de convidar contribuições ou autorizar cópias.
