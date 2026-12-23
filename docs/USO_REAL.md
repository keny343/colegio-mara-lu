# Preparar o sistema para o uso real

O script `backend/scripts/preparar-uso-real.js` retira os dados de teste sem apagar nada.

## 1. Ver o estado (não altera nada)

```
cd backend
npm run preparar:uso-real
```

Mostra quantas contas, matrículas, inscrições e turmas de teste ainda estão activas, quantos administradores reais existem e as 15 verificações de qualidade dos dados do BI.

## 2. Antes de arquivar

- Crie pelo menos uma conta de administrador real (fora de `*.demo@colegio.ao`). Sem ela o script recusa arquivar a demo.
- Só arquive depois da defesa do TFC: o BI deixa de ter dados para mostrar até a escola lançar os seus.

## 3. Arquivar

```
npm run preparar:uso-real -- --arquivar --confirmar
```

Opções: `--so-demo` (só as contas `*.demo@colegio.ao`) ou `--so-teste` (só as contas `@teste.colegio.ao`). `--confirmar` é obrigatório numa base remota (TiDB).

O que muda:

- as contas de teste ficam inactivas e com uma senha aleatória (as senhas publicadas deixam de funcionar);
- as matrículas activas passam a «cancelada» e saem do BI e das pautas;
- as inscrições pendentes ou em análise passam a «cancelada»;
- as turmas de teste sem alunos reais ficam inactivas.

O estado anterior fica em `backend/backups/arquivo-….json`. Este ficheiro tem os hashes das senhas antigas e não vai para o Git (`.gitignore`).

## 4. Voltar atrás

```
npm run preparar:uso-real -- --repor backups/arquivo-AAAAMMDD-HHMMSS.json --confirmar
```
