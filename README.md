# Nítida

Organizador financeiro pessoal para iOS e Android, em português do Brasil e em reais. Esta entrega prioriza o fluxo de extrato offline, sem cadastro, servidor, sincronização ou serviço pago obrigatório.

## Executar no macOS

- Node 24 e npm. O [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/) usa React Native 0.88 e React 19.3; o lockfile fixa as versões resolvidas.
- iOS: Xcode com runtime de simulador, ferramentas de linha de comando e CocoaPods. Se necessário, selecione o Xcode para a sessão com `export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.
- Android: Android Studio, SDK e emulador, JDK 17 e `ANDROID_HOME` configurado. O build validado usa SDK Platform 37.0, Build Tools 37.0.0 e NDK 27.1.12297006. O emulador pode rodar API 36.
- `npm ci`; depois `npm run ios` ou `npm run android`. Esses comandos geram o projeto nativo local e iniciam o Metro. Para abrir no Xcode: `npx expo prebuild --platform ios`, `npx pod-install`, depois abra `ios/Nitida.xcworkspace` (ou o workspace único gerado em `ios/`), selecione um simulador e execute o scheme do app. Para validar sem Metro: `npx expo run:ios --configuration Release --no-bundler`.
- APK de desenvolvimento: `npx expo prebuild --platform android`, depois `cd android && ./gradlew :app:assembleDebug`. Saída: `android/app/build/outputs/apk/debug/app-debug.apk`. O APK debug usa Metro. Para o teste offline, rode também `./gradlew :app:assembleRelease` e instale `android/app/build/outputs/apk/release/app-release.apk` com `adb install -r`. A variante local tem bundle embarcado e assinatura de desenvolvimento, não de loja. Use `-PreactNativeArchitectures=arm64-v8a` para reproduzir os APKs ARM64 deste ciclo.

## Roteiro do extrato fictício

1. Na demonstração, toque em **Importar extrato fictício**. Confira as oito linhas, inclusive os dois cafés de R$ 24,00 com IDs distintos.
2. Toque em **Confirmar importação (8)**. O painel mostra **R$ 324,90** de despesas e **R$ 4.800,00** de receitas em dezembro de 2026.
3. Toque em **Despesas**. A lista contém R$ 186,90 + R$ 24,00 + R$ 24,00 + R$ 120,00 − R$ 30,00. Transferência e pagamento da fatura não entram nessa composição.
4. Feche e reabra. Os lançamentos continuam na demonstração. Reabra o extrato: nenhuma linha estará elegível. Para testar sobreposição no seletor, use [extrato-sobreposto.csv](fixtures/extrato-sobreposto.csv) com a conta **Conta principal**: há uma duplicata, duas linhas novas, uma ambiguidade e uma data inválida.
5. Importe [conta-reserva.ofx](fixtures/conta-reserva.ofx) com destino **Reserva** para registrar a outra ponta da transferência. Em **Contas**, é possível desfazer o último lote, exportar JSON local, excluir a base ativa ou alternar para a base pessoal. Para usar o seletor offline, copie antes os arquivos para armazenamento local do dispositivo.

## Arquitetura e decisões

- [Domínio](src/finance.ts): centavos inteiros com sinal de caixa; datas civis ISO sem conversão de fuso. O período inicial é o mês atual na base pessoal e dezembro de 2026 na simulação; pode ser alterado no painel. No saldo registrado entram receitas, despesas à vista, transferências e pagamentos; compras e estornos no cartão compõem despesas, não saldo de caixa. Nesse recorte, estorno é sempre de cartão, e o saldo parte de zero. A lista de composição vem da própria função que calcula os totais.
- [Importadores](src/statements.ts): CSV UTF-8 com cabeçalho `data;descricao;valor;tipo;id`, separador `;`, data `AAAA-MM-DD`, sinal e duas casas decimais, descrição opcionalmente entre aspas e ID opcional. Tipos: `receita`, `despesa`, `transferencia`, `compra`, `pagamento` e `estorno`. OFX de conta em BRL com uma lista `BANKTRANLIST`, blocos `STMTTRN`, `DTPOSTED`, `TRNAMT`, `NAME` ou `MEMO`, e `FITID` quando presente. O tipo inferido no OFX precisa ser revisado. Use um nome estável por conta de origem. Outros dialetos, codificações e layouts de cartão não são garantidos.
- [Persistência](src/database.ts): SQLite com versão de schema. O lote tem digest do conteúdo, formato, conta e data; o arquivo de origem não é armazenado. Uma reimportação idêntica é bloqueada por conta; IDs do extrato reconhecem sobreposição. Sem ID estável, semelhança só pede revisão. Itens com IDs diferentes continuam distintos mesmo com descrição, data e valor iguais. O desfazer afeta apenas linhas vinculadas ao último lote.
- **Separação de dados:** demonstração e pessoal usam arquivos SQLite independentes. A base pessoal não recebe sementes sintéticas; alternar a interface não copia nem mescla dados.

## Privacidade

O banco guarda descrições, datas, valores, tipos, conta e identificadores de extrato no diretório privado do app. Não há criptografia independente do SQLite, senha do app ou promessa de proteção em aparelho comprometido. O sistema pode incluir dados em backups conforme sua configuração; exclusão lógica não equivale a apagamento físico. A importação copia para cache para leitura e remove essa cópia ao concluir. No iOS, a exportação gera JSON no cache para a folha de compartilhamento; escolha **Salvar em Arquivos** para salvar no aparelho. No Android, o JSON é escrito na pasta local escolhida no seletor do sistema (se necessário, crie uma subpasta). A exportação não oculta valores. Uma interrupção abrupta pode deixar cópias transitórias. A ação de excluir não remove originais, backups nem exportações salvas em outros lugares. Não há analytics nem envio automático de dados.

Antes de publicação: validar backup/restauração e proteção de arquivos nos dois sistemas, limpeza após interrupções, acessibilidade em aparelhos, limites reais dos formatos, política de privacidade e o processo de exclusão. Open Finance real fica fora do escopo: qualquer integração futura deve passar por participante autorizado e revisão regulatória (Banco Central), contratual, de segurança e de privacidade, com fontes oficiais atualizadas antes da implementação. O app não solicita credenciais bancárias.

## Verificação

`npm run lint`, `npm run typecheck` e `npm test`. Os testes exercitam domínio, CSV, OFX e SQL real via SQLite do Node (adaptador de teste, não o bridge nativo). O fluxo de integração verifica sobreposição, itens idênticos legítimos, rollback, desfazer, reabertura do banco e isolamento. Os resultados de build nativo e de execução em simulador são verificações distintas.

## Contas, cartões e planejamento

Em **Contas**, cadastre contas e cartões com dias de fechamento e vencimento. As movimentações manuais usam o tipo escolhido: uma transferência manual cria as duas pontas atomicamente; extratos importados podem ser associados depois em **Movimentações**. Um pagamento de fatura movimenta o caixa, mas não volta a compor despesas. Compras e estornos de cartão precisam de um cartão associado para compor uma fatura. Nas compras parceladas, o total é repartido em centavos inteiros e o resíduo é distribuído nas primeiras parcelas; a data contábil de cada parcela avança mês a mês. Fechamento inclui compras feitas no próprio dia; o segundo mês é usado quando a compra passa do fechamento e o vencimento nominal é anterior ou igual a ele. Dias que não existem no mês usam o último dia.

O cenário adicional pode ser reproduzido na demonstração: cadastre **Reserva** e **Cartão fictício** (fecha dia 20, vence dia 5). Lance R$ 360,00 em 3 parcelas em 20/12/2026, um estorno de R$ 30,00 para a fatura de 05/01/2027 e um pagamento de R$ 90,00 para a mesma fatura. A primeira fatura é liquidada; as próximas ficam em R$ 120,00. Em contas diferentes, registre ou associe a transferência sintética de R$ 500,00. Esse cenário também roda como teste de integração; para evitar somar o cenário manual ao cenário inicial, desfaça o lote inicial ou use uma demonstração sem lançamentos.

Em **Planejamento**, orçamentos por categoria comparam o limite ao gasto do mês. Metas e compromissos são registros de planejamento e não alteram saldo realizado. Investimentos são posições manuais com data e origem, sem cotações, custódia ou recomendações. Categorias podem ser corrigidas em um lançamento; a regra para transações futuras usa a descrição exata normalizada. Sem regra pessoal, as sugestões mostram a categoria inferida por palavra na descrição. O botão de ocultar valores não protege nem altera os dados persistidos ou exportados.

## Open Finance simulado

Na **Demonstração → Contas → Open Finance simulado**, escolha Banco Ipê ou Cooperativa Horizonte (ambas fictícias), marque **Contas** e/ou **Movimentações** e indique o prazo de 1, 7 ou 30 dias. A autorização ainda não importa nada. Toque em **Atualizar dados simulados** para gerar os dados locais. A atualização repetida não duplica os registros. Use **Simular expiração** para testar a passagem do prazo sem alterar o relógio; ou **Revogar autorização simulada**. As duas ações bloqueiam novas atualizações e preservam os registros já importados. **Remover dados fictícios importados** é uma ação separada e não altera a autorização. Não há consultas de rede, coleta de credenciais nem simulação na base pessoal.

Para uma futura integração **real**, comece pela documentação oficial do [Banco Central do Brasil](https://www.bcb.gov.br/estabilidadefinanceira/openfinance) e pelos [padrões do Open Finance Brasil](https://openfinancebrasil.atlassian.net/wiki/spaces/OF). Trabalhe com participante autorizado; valide papéis e obrigações, escopos e trilha de consentimento, revogação e retenção, interoperabilidade, testes e certificações exigíveis. Essas decisões ficam fora do app e exigem análise regulatória, contratual, de segurança e de privacidade antes de implementar.

### Teste de interface iOS

Em um simulador de teste com instalação nova (base de demonstração vazia), rode `npx expo prebuild --platform ios` e instale os pods. Com a gem `xcodeproj` disponível no Ruby (dependência do CocoaPods), rode `ruby tests/ios/configure.rb`. Execute:

```sh
xcodebuild test -workspace ios/Nitida.xcworkspace -scheme Nitida \
  -configuration Release -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  -parallel-testing-enabled NO -resultBundlePath /tmp/nitida-ui.xcresult
```

O teste automatizado usa o bundle de produção embarcado, sem Metro. Para execução manual final, confirme também seletor de arquivos, exportação pela folha de compartilhamento, modo avião, tema e tamanho de fonte. Use somente os extratos fictícios nas capturas.

## Evidências da entrega

| Camada | Ambiente | Resultado |
| --- | --- | --- |
| CI | GitHub Actions, Node 24 | Lint, TypeScript estrito e seis testes de domínio e integração SQLite. |
| Build iOS | Xcode 27.3, simulador iPhone 18 Pro | Release compilada e instalada com bundle embarcado. |
| Execução iOS | iPhone 18 Pro simulado | Dois testes XCTest aprovados: importação, detalhamento, persistência após relançar, reimportação e revogação simulada. O seletor de Arquivos abriu e a exportação apresentou **Save to Files**; seleção da fixture e gravação final no iOS não foram comprovadas. |
| Build Android | Gradle, SDK Platform 37.0, ARM64 | APK debug e APK release local, ambos gerados. |
| Execução Android | Emulador API 36, modo avião, Wi‑Fi desligado | Revisão, confirmação, despesas de R$ 324,90, relançamento e persistência; seleção de CSV e OFX, importação parcial e desfazer preservando o lote original; exportação JSON em pasta local, registro de orçamento e ocultação de valores. |

[Painel iOS](docs/capturas/ios-painel.png) · [Despesas iOS](docs/capturas/ios-despesas.png) · [Painel Android](docs/capturas/android-painel.png) · [Despesas Android](docs/capturas/android-despesas.png) · [Tema escuro Android](docs/capturas/android-escuro.png) · [Revisão de CSV no Android](docs/capturas/android-revisao.png) · [Planejamento Android](docs/capturas/android-planejamento.png) · [Revogação simulada iOS](docs/capturas/ios-open-finance.png).

O build local é de desenvolvimento, não uma publicação nas lojas. Não houve testes em aparelhos físicos. A auditoria de dependências sinalizou versões transitivas de ferramentas Expo, relacionadas a `plist` e `minimatch`; revise as correções suportadas pelo SDK antes da distribuição, sem substituir a matriz nativa por um downgrade forçado.
