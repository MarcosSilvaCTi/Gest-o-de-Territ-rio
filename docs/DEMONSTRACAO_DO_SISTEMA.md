# Demonstração do sistema

## Antes de apresentar

- Inicie o site local (`pnpm dev`) ou abra a implantação de demonstração.
- Use uma conta de teste numa congregação de teste e dados fictícios. Não mostre telefone, e-mail ou relatórios reais de pessoas.
- Deixe uma pessoa, um território, uma saída e uma conclusão de exemplo cadastrados para a apresentação.
- Abra também o [guia de arquitetura](ARQUITETURA.md) para consultar termos e relacionamentos.

## Roteiro visual

### 1. Entrada e autorização

Mostre a seleção de cidade e congregação e explique que a conta é autenticada pelo Supabase Auth. O acesso depende de uma solicitação aprovada naquela congregação.

### 2. Visão geral

Mostre os indicadores, atividades do período escolhido e as notificações. Explique que os números são calculados a partir dos registros que o banco permite consultar para aquela congregação.

### 3. Pessoas e territórios

Cadastre ou abra uma pessoa fictícia e um território de exemplo. Explique que ambos pertencem a uma congregação através de `congregation_id`.

### 4. Saída de campo e designação

Crie uma designação com data, horário, dirigente, local de saída e território. Mostre a busca e o botão de compartilhamento para WhatsApp; ele prepara o texto para envio manual.

### 5. Conclusão e relatório

Registre uma conclusão de exemplo. Em **Atividade de campo**, escolha um período e baixe o Excel. Explique que a planilha é montada pelo frontend com os registros autorizados retornados pelo Supabase.

### 6. Configurações

Mostre a quantidade de territórios e os pedidos de acesso. Se demonstrar administração geral, use uma congregação fictícia e mostre como cadastrá-la antes de existir a conta do primeiro administrador; depois, o pedido dessa pessoa pode ser aprovado.

## Fechamento técnico

Explique o fluxo: React coleta a interação, TypeScript descreve os dados, `supabase-js` chama a API, e PostgreSQL com RLS decide quais linhas podem ser lidas ou alteradas. O Vite serve o projeto durante o desenvolvimento e gera o pacote da implantação.
