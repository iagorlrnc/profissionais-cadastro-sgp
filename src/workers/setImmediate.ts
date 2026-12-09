// Deve ser importado antes de qualquer uso do exceljs no worker.
// O exceljs embute um polyfill de setImmediate que, num worker do tipo módulo (sem importScripts),
// acha que está numa janela e usa postMessage: as mensagens internas vão para a página e a
// geração do arquivo nunca termina. Com um setImmediate próprio, o polyfill não é instalado.
type Task = () => void;
const g = globalThis as unknown as { setImmediate?: (fn: (...args: unknown[]) => void, ...args: unknown[]) => number; clearImmediate?: (id: number) => void };

if (typeof g.setImmediate !== 'function') {
  const channel = new MessageChannel();
  const tasks = new Map<number, Task>();
  const queue: number[] = [];
  let next = 1;
  channel.port1.onmessage = () => {
    const id = queue.shift();
    if (id === undefined) return;
    const task = tasks.get(id);
    tasks.delete(id);
    task?.();
  };
  g.setImmediate = (fn, ...args) => {
    const id = next++;
    tasks.set(id, () => fn(...args));
    queue.push(id);
    channel.port2.postMessage(0);
    return id;
  };
  g.clearImmediate = (id) => { tasks.delete(id); };
}

export {};
