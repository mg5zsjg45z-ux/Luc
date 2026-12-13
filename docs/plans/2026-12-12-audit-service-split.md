# Plano de divisão dos serviços próximos ao limite

Status: proposta de refatoração incremental (P2-2). Não autoriza alteração
do modelo persistido nem da semântica de sincronização.

## TaskService

O levantamento encontrou 1198 linhas físicas. O serviço já delega foco,
tempo, arquivamento e efeitos auxiliares. Antes de adicionar responsabilidade:

1. Caracterizar movimentação e ordenação de tarefas com os testes atuais
   e acrescentar cobertura para subtarefas, filtros e ordem persistida.
2. Extrair a responsabilidade de ordenação (moveUp, moveDown, moveToTop,
   moveToBottom) para um serviço dedicado, mantendo a fachada pública
   e as ações existentes.
3. Verificar ações emitidas, atomicidade, seleção e foco; executar
   task.service.spec.ts, checkFile e typecheck.

## ConflictResolutionService

O levantamento encontrou 1182 linhas físicas. Já existem serviços de estado
de entidade, detecção, planejamento, recriação de operações, preservação em
lote e notificação de resolução. Evitar outro serviço genérico.

1. Mapear as responsabilidades ainda concentradas no orquestrador.
2. Isolar computações puras e delegar planejamento ao serviço existente,
   mantendo ordem de replay, fronteiras de lock e transações.
3. Exigir testes de caracterização e reprodução antes de mudanças de sync,
   incluindo conflict-resolution.service.spec.ts,
   conflict-resolution-persistence.integration.spec.ts e
   conflict-resolution.disjoint-merge.spec.ts.
4. Executar frozen-state e build frio. Não modificar fixtures para acomodar
   resultados e não aumentar o limite de linhas do lint.

## Gate de efeitos de sincronização (P1-5)

O contrato já está documentado em
[Boundary 2](../sync-and-op-log/contributor-sync-model.md#boundary-2--the-selector-boundary).
Os efeitos novos devem preferir ações locais. Para fontes esparsas mutantes,
usar afterInitialSyncDoneStrict$, capturar o estado da emissão e aplicar
waitForSyncWindow. Não aplicar o gate indiscriminadamente a efeitos de UI.
Uma mudança de comportamento de sync depende de reprodução E2E ou seed
determinística, conforme o contrato existente.

## Critério de conclusão

Manter a API pública, a ordem de operações, o limite de linhas e a cobertura.
Submeter cada extração separadamente, sem combinar com novas funcionalidades.
