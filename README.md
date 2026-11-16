# BUGGS

Este repositório contém um projeto Android para empacotar uma versão web publicada do BUGGS em um APK instalável.

## Gerar APK pelo GitHub

1. Publique a interface web funcional do BUGGS em uma URL acessível pelo celular.
2. Abra a aba **Actions** deste repositório.
3. Selecione **Build BUGGS Android APK** e clique em **Run workflow**.
4. Informe a URL da versão web publicada do BUGGS.
5. Aguarde a execução terminar.
6. Abra a execução concluída e baixe o artefato **BUGGS-Android-debug**.

O arquivo gerado é um APK de depuração, sem assinatura de distribuição. Ele serve para instalação e testes. Uma versão release assinada exige uma chave privada guardada nos GitHub Actions Secrets.

## Limitação importante

Este APK é um contêiner Android WebView: ele abre a URL fornecida ao iniciar. Ele não transforma automaticamente arquivos Perchance/PJS em uma aplicação offline. A URL precisa apontar para uma versão web que já funcione.

O projeto GGUF também depende de um servidor llama.cpp acessível pelo aparelho. Em Android, 127.0.0.1 aponta para o próprio celular; para um servidor em outro computador, use um endereço de rede alcançável pelo telefone e mantenha-o protegido. O manifesto permite HTTP para compatibilidade com servidores locais; prefira HTTPS para o site e não exponha o servidor GGUF à internet.

## Estrutura Android

- app/ — aplicativo Android WebView.
- .github/workflows/build-android-apk.yml — geração manual do APK no GitHub Actions.
- settings.gradle.kts e build.gradle.kts — configuração Gradle.
