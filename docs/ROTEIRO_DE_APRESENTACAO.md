# Roteiro de apresentação (5 minutos)

## Abertura

“Este projeto é um sistema web para organizar territórios e saídas de campo. Ele permite que várias congregações usem a mesma aplicação, mantendo cada organização com seus próprios dados e administradores.”

## Tecnologias

“No frontend usei React para dividir a interface em componentes, TypeScript para definir os formatos e reduzir erros, e Vite para desenvolvimento e geração da versão de produção. O CSS cuida do visual responsivo. ExcelJS monta relatórios em Excel.”

## Autenticação e autorização

“O Supabase Auth autentica a pessoa por e-mail e senha. Depois, o sistema confere se há um vínculo aprovado em `congregation_memberships` para a congregação escolhida. Autenticar responde ‘quem é você’; autorizar responde ‘o que pode fazer aqui’.”

## Banco e segurança

“O PostgreSQL mantém congregações, pessoas, territórios, designações e conclusões. Os registros de negócio têm `congregation_id`. As políticas RLS verificam a congregação e o usuário no banco em cada acesso. Por isso a segurança não depende só da tela ou de um filtro JavaScript.”

## Demonstração

1. Entre e mostre a seleção de cidade/congregação.
2. Mostre pessoas e territórios.
3. Crie ou abra uma saída/designação e explique a ligação entre pessoa e território.
4. Mostre uma conclusão e o relatório por intervalo de datas.
5. Abra Configurações e mostre aprovação de acesso e quantidade de territórios.

## Encerramento

“O frontend chama a API do Supabase com a sessão do usuário. O banco valida o acesso por RLS e retorna os dados permitidos. O projeto pode ser publicado em um repositório público, mas cada instalação deve configurar seu próprio Supabase e não compartilhar chaves secretas.”

## Versão curta para “o que você aprendeu?”

“Aprendi a separar interface, autenticação, regras de autorização e persistência. Também aprendi a modelar relações, versionar alterações do banco com migrações, tratar respostas assíncronas e proteger dados multi-organização no próprio PostgreSQL.”

## Observação honesta sobre o WhatsApp

“O botão atual prepara uma mensagem e abre o WhatsApp para envio manual. A integração oficial com a API da Meta e o processamento automático de áudio ainda não fazem parte do fluxo publicado.”
