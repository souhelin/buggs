# BUGGS para Android — GGUF no próprio aparelho

O BUGGS executa modelos GGUF localmente no Android usando llama.cpp via JNI. Não precisa de llama-server, computador externo ou API de LLM.

## Como usar

1. Instale o APK gerado pelo GitHub Actions.
2. Abra **Configurações** (ícone de engrenagem) → **Modelo GGUF**.
3. Toque em **Escolher arquivo .gguf** e selecione o modelo no armazenamento do Android.
4. O app copia o arquivo para sua pasta privada e mantém a cópia para os próximos usos.
5. Toque em **Carregar modelo no aparelho**. Depois de carregar, converse normalmente.

O modelo não é incluído no APK. O usuário escolhe o arquivo GGUF que já possui no dispositivo. O arquivo é copiado para o armazenamento privado do app porque o motor nativo precisa de um caminho de arquivo local.

## Requisitos e limites

- Android 10 (API 29) ou superior.
- Aparelho Android ARM64 (arm64-v8a).
- O motor desta versão usa CPU; aceleração Vulkan/OpenCL não está ativada na configuração atual.
- A RAM e o espaço livre limitam o tamanho do modelo. Em aparelhos com pouca memória, comece com GGUF pequeno (por exemplo, 0.5B–1.5B, quantização Q4). Modelos grandes podem falhar ao carregar ou deixar o aparelho sem memória.
- O contexto inicial é de 2048 tokens, compartilhados entre mensagens e resposta. A conversa nativa usa até 512 tokens na resposta e descarta turnos antigos quando necessário; uma mensagem individual grande demais é rejeitada com aviso. Na interface anterior, o limite da resposta é configurável e reduzido quando necessário para caber no contexto.
- Entrada de imagens não está implementada no motor local desta versão.
- A pesquisa DuckDuckGo continua disponível na interface anterior e usa internet; a inferência GGUF em si funciona offline depois que o modelo está carregado.
- O chat nativo salva apenas a conversa atual; iniciar outra apaga essa conversa. As conversas da interface anterior continuam separadas, sem migração automática. Pesquisa, anexos e os demais recursos antigos ainda estão nessa interface, acessível pelo menu **Recursos da interface anterior**.

## Tema

O chat nativo acompanha o tema claro/escuro do Android. Na interface anterior também é possível escolher Claro ou Escuro manualmente.

## Build no GitHub Actions

1. Abra a aba **Actions**.
2. Execute **Build BUGGS Android APK** (ou aguarde uma execução após mudanças no app).
3. Baixe o APK:
   - **Releases → BUGGS Android (último build)** (tag `buggs-android-latest`): publicado a cada build da branch `main` ou execução manual nela. Não consome a cota de armazenamento de artefatos do Actions.
   - Ou o artefato da execução (retido por 7 dias): **BUGGS-Android-release-signed** quando a chave de release está configurada, ou **BUGGS-Android-debug** caso contrário. Se a cota de artefatos da conta estiver esgotada, o upload é ignorado sem falhar o build.
4. Extraia e instale o APK do ZIP correspondente.

O workflow baixa uma versão fixa da biblioteca llama.kt, inicializa as dependências nativas llama.cpp e compila o APK com Android NDK.

### APK release assinado

Quando os secrets abaixo estão configurados no repositório, o workflow gera o APK release assinado em vez do APK de depuração (evitando compilar duas vezes o motor nativo):

- `KEYSTORE_BASE64`: conteúdo do arquivo `.jks` em Base64.
- `KEYSTORE_PASSWORD`: senha do keystore.
- `KEY_ALIAS`: alias da chave (padrão `app` se vazio).
- `KEY_PASSWORD`: senha da chave (padrão `KEYSTORE_PASSWORD` se vazio).

O keystore é decodificado apenas no diretório temporário do runner e nunca é commitado. Sem esses secrets, apenas o APK de depuração é gerado.

## Tecnologia

- Chat e seleção de modelo nativos em Jetpack Compose, com Material 3 Expressive experimental, tipografia padrão Roboto e símbolos Material arredondados. As cores neutras preservam a identidade visual do BUGGS.
- Interface anterior local em WebView para os recursos ainda não migrados; seu histórico permanece separado do chat nativo.
- Inferência nativa GGUF com llama.cpp/llama.kt (JNI).
- Seleção de arquivos por Android Storage Access Framework.
- Pesquisa DuckDuckGo por ponte Android restrita aos domínios oficiais.
