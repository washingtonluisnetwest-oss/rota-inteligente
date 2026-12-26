# Rota Inteligente

Aplicativo Android inicial para operação de entregas porta a porta. O operador cadastra entregas ou importa paradas de um CSV, atribui entregadores e acompanha o último GPS compartilhado. O entregador recebe a sequência de paradas, abre o destino no Google Maps e registra entrega concluída ou tentativa sem sucesso.

## Importar uma rota CSV

No painel do operador, selecione um entregador (opcional) e toque em **Importar rota de arquivo CSV**. O app aceita até 500 entregas por arquivo, com vírgula ou ponto e vírgula como separador, cabeçalho em português ou inglês e campos entre aspas.

Cabeçalhos obrigatórios: `cliente`, `endereco`, `cidade`. Opcionais: `telefone`, `observacoes`, `ordem`. Sem a coluna `ordem`, a sequência original das linhas é mantida. A importação cadastra as paradas nessa sequência; ela não calcula a rota mais curta. O operador pode deixar as paradas sem entregador e atribuí-las depois.

Veja [`exemplo-entregas.csv`](exemplo-entregas.csv) como modelo.

## Preparar o backend

O GPS e os dados precisam de um backend acessível pela internet para sincronizar entre os aparelhos.

1. Crie um projeto Supabase.
2. No **SQL Editor**, execute todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql).
3. Crie um usuário no app para a conta do operador. No **SQL Editor** do Supabase, transforme a conta em operador:

   ```sql
   update public.profiles
   set role = 'operator'
   where email = 'seu-email@exemplo.com';
   ```

4. No Supabase, copie a URL do projeto e a chave **anon/publicável**. Nunca use `service_role`/chave secreta no aplicativo.
5. Ao abrir o app em cada aparelho, informe a URL e a chave pública na tela **Conectar operação**. A configuração fica salva localmente no aparelho.
6. Os entregadores podem criar a própria conta no app. O cadastro inicial é de entregador. Cadastre a conta do operador primeiro e, em seguida, atribua as entregas.

Mantenha a confirmação de e-mail do Supabase conforme a política da operação. A localização só é coletada depois que o entregador inicia uma entrega em rota e é interrompida ao finalizar ou registrar uma tentativa sem sucesso. O Android exige permissão de localização em segundo plano para continuar o serviço com a tela bloqueada; o serviço exibe uma notificação persistente.

## Gerar e instalar o APK de teste

O repositório inclui o workflow **Android APK** em GitHub Actions. O workflow gera um APK independente com o bundle JavaScript incluído; ele não precisa do Metro ou de um computador para abrir. Depois de enviar o projeto para o GitHub, abra **Actions → Android APK → Run workflow**, aguarde a execução ficar verde, baixe o artefato `rota-inteligente-beta-apk`, extraia `app-release.apk` e instale no Android. Autorize a instalação de apps da fonte usada para baixar o APK. A assinatura de teste é para beta, não para publicar na Play Store.

Para desenvolver localmente, use Node.js compatível com Expo SDK 58 e execute:

```sh
npm ci
npx expo run:android
```

Esse comando requer Android SDK e um aparelho/emulador conectado.

## Escopo desta versão

Esta versão é um MVP inicial: cadastro/atribuição de entregas, importação CSV, atualização de status, histórico de eventos, navegação pelo Google Maps e compartilhamento do último GPS durante uma entrega ativa. A ordem importada é preservada, mas não há otimização automática de trajeto, comprovante por foto/assinatura, cobrança, notificações ao cliente nem painel web. A frequência de localização depende das condições do aparelho, da rede e das políticas de bateria do Android; não é garantido um intervalo exato.

Antes de usar em produção, configure backups e retenção de dados no Supabase, revise as permissões e a política de privacidade da operação e teste o rastreamento em cada modelo de aparelho usado pela equipe.
