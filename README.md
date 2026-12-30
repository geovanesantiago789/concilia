# Concilia — CLI de Conciliação Financeira em Centavos

[![CI](https://github.com/geovanesantiago789/concilia/actions/workflows/ci.yml/badge.svg)](https://github.com/geovanesantiago789/concilia/actions/workflows/ci.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-24%20Zero--Dependencies-339933?logo=nodedotjs&logoColor=white)
![Precision](https://img.shields.io/badge/Math-Integer%20Cents%20%7C%20Atomic%20Lock-10B981)
![Security](https://img.shields.io/badge/Security-UTF--8%20%26%20CSV--Injection%20Guard-blue)


CLI de conciliação de pagamentos para comparar um lote de pedidos com o extrato de liquidações correspondente. Produz um relatório por referência com valores em centavos e números de linha dos arquivos originais. Referências duplicadas ficam pendentes para revisão, evitando aprovar automaticamente um pareamento ambíguo.

## Arquitetura

Node.js 24.24 com módulos nativos. O leitor valida UTF-8 e limita cada arquivo a 2 MiB e 25.000 registros. O domínio usa inteiros em centavos e agrupa por referência. A escrita usa um arquivo de bloqueio exclusivo por destino, verifica se já existe relatório e renomeia o arquivo temporário após gravar seu conteúdo. O bloqueio coordena processos da Concilia que gravam no mesmo volume local. Reserve o nome da saída para a CLI durante a execução.

```mermaid
flowchart LR
    P[Pedidos CSV] --> V[Leitura e validação]
    L[Liquidações CSV] --> V
    V --> M[Pareamento por referência]
    M --> S[Resumo JSON em stdout]
    M --> R[Relatório JSON ou CSV]
    R --> O[Publicação atômica]
```

## Execução local no PowerShell

Execute na pasta do projeto. A versão do Node está fixada em `.node-version` e todos os módulos são nativos.

```powershell
node --version
New-Item -ItemType Directory -Path out -Force | Out-Null
node src/cli.js --pedidos examples/pedidos.csv --liquidacoes examples/liquidacoes.csv --saida out/relatorio.json
$LASTEXITCODE
Get-Content out/relatorio.json
node --test
```

O exemplo retorna `2` e gera cinco resultados. `PED-101` concilia, `PED-102` tem diferença de R$ 0,01 a menor, `PED-103` está sem liquidação, `PED-104` aparece duas vezes no extrato e `PED-105` está sem pedido. Use `--formato csv --saida out/relatorio.csv` para abrir o detalhamento em uma planilha. Para repetir uma execução, escolha um novo caminho de saída.

Após encerramento forçado, pode sobrar um arquivo `.concilia.lock`. Use outro destino ou remova o arquivo de bloqueio depois de verificar que a execução anterior terminou.

## Contrato dos arquivos

| Arquivo | Cabeçalho | Linha de exemplo |
| --- | --- | --- |
| Pedidos | `referencia;valor_previsto` | `PED-101;150,00` |
| Liquidações | `referencia;valor_liquidado` | `PED-101;150,00` |

Use UTF-8, `;` como separador e vírgula decimal com dois dígitos, sem separador de milhar. O valor deve estar entre `0,00` e `9999999,99`. A referência tem até 64 caracteres, começa com letra ASCII ou dígito e pode conter ponto, hífen e sublinhado. A comparação diferencia maiúsculas e minúsculas. O modelo pressupõe uma liquidação líquida por pedido em um único lote e moeda. Agregações, estornos e parcelamentos requerem normalização prévia.

O resumo totaliza as linhas recebidas, inclusive duplicidades. O saldo `deltaPareadoCentavos` soma apenas diferenças de pares inequívocos, calculadas como `liquidado - previsto`. Relatórios JSON incluem resumo e detalhe. Relatórios CSV incluem o detalhe com as linhas de origem separadas por `|`. O resumo também sai em `stdout` nos dois formatos.

| Código de saída | Significado |
| --- | --- |
| `0` | Relatório publicado sem pendências |
| `2` | Relatório publicado com pendências para análise |
| `1` | Erro de argumentos, entrada ou gravação |
