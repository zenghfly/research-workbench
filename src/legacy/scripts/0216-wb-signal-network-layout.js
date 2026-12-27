
const networkLayout = (() => {
  function isOncology(path) {
    return path.id.startsWith('tpmyc-');
  }

  function overview(maps) {
    const width = 1120;
    const topics = maps.filter(path => path.id === 'adcy7');
    const bands = [
      {id:'core', maps:maps.filter(path => !isOncology(path) && path.id !== 'adcy7'), left:22, breadth:640, columns:4},
      {id:'topics', maps:topics, left:674, breadth:113, columns:1},
      {id:'oncology', maps:maps.filter(isOncology), left:801, breadth:297, columns:2}
    ].filter(band => band.maps.length);
    const rows = Math.max(3, ...bands.map(band => Math.ceil(band.maps.length / band.columns)));
    const height = 90 + rows * 180;
    const hubs = [];
    const points = new Map();
    const groups = [];

    for (const band of bands) {
      const {id, maps, left, breadth, columns} = band;
      const pitch = breadth / columns;
      groups.push({id,x:left + 6,y:25,width:breadth - 12,height:height - 50,count:maps.length});
      maps.forEach((path, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const count = path.nodes.length;
        const x = left + pitch * (col + 0.5) + (row % 2 ? (col % 2 ? -6 : 6) : 0);
        const y = id === 'topics' ? height / 2 - 31 : 106 + row * 180 + ((col + row) % 2 ? 16 : 0);
        const r = Math.min(25, 16 + count * 0.45);
        hubs.push({id:path.id, x, y, r});

        // Keeping the entry order around each hub preserves local neighborhoods.
        // The small deterministic offsets keep dense clusters from looking like dials.
        path.nodes.forEach((node, nodeIndex) => {
          const angle = -Math.PI * (0.52 + col * 0.075) + nodeIndex * (2 * Math.PI / Math.max(count, 1));
          const shift = [0, 5, -3, 2, -6][(nodeIndex + index) % 5];
          const dx = Math.cos(angle) * (51 + Math.min(count, 16) * 0.47 + shift);
          const dy = Math.sin(angle) * (41 + Math.min(count, 16) * 0.4 + shift);
          points.set(path.id + '/' + node.id, {x:x + dx, y:y + dy, r:count > 10 ? 4.9 : 5.6});
        });
      });
    }
    return {width, height, hubs, points, groups};
  }

  function indexPath(path) {
    const order = new Map(path.nodes.map((node, index) => [node.id, index]));
    const next = new Map(path.nodes.map(node => [node.id, new Set()]));
    const prev = new Map(path.nodes.map(node => [node.id, new Set()]));
    const neighbors = new Map(path.nodes.map(node => [node.id, new Set()]));
    function canReach(start, finish) {
      const seen = new Set();
      const pending = [start];
      while (pending.length) {
        const id = pending.pop();
        if (id === finish) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const neighbor of next.get(id)) pending.push(neighbor);
      }
      return false;
    }
    for (const edge of path.edges) {
      if (!order.has(edge.from) || !order.has(edge.to) || edge.from === edge.to) continue;
      neighbors.get(edge.from).add(edge.to);
      neighbors.get(edge.to).add(edge.from);
      // Feedback and cycle-closing edges still render but do not push ranks rightward.
      if (edge.kind === 'feedback' || canReach(edge.to, edge.from)) continue;
      next.get(edge.from).add(edge.to);
      prev.get(edge.to).add(edge.from);
    }
    return {order, next, prev, neighbors};
  }

  function levelsFor(index) {
    const {order, next, prev} = index;
    const ranks = new Map([...order.keys()].map(id => [id, 0]));
    const waiting = new Map([...prev].map(([id, entries]) => [id, entries.size]));
    const ready = [...waiting.keys()].filter(id => waiting.get(id) === 0);
    for (let head = 0; head < ready.length; head++) {
      const id = ready[head];
      for (const neighbor of next.get(id)) {
        ranks.set(neighbor, Math.max(ranks.get(neighbor), ranks.get(id) + 1));
        waiting.set(neighbor, waiting.get(neighbor) - 1);
        if (waiting.get(neighbor) === 0) ready.push(neighbor);
      }
    }
    return ranks;
  }

  function clustersFor(index, ranks) {
    const {order,neighbors} = index;
    const remaining = new Set(order.keys());
    const clusters = [];
    for (const id of order.keys()) {
      if (!remaining.delete(id)) continue;
      const queue = [id];
      for (let head = 0; head < queue.length; head++) {
        for (const neighbor of neighbors.get(queue[head])) {
          if (remaining.delete(neighbor)) queue.push(neighbor);
        }
      }
      const levels = [];
      queue.sort((a, b) => order.get(a) - order.get(b));
      for (const node of queue) {
        const tier = ranks.get(node);
        if (!levels[tier]) levels[tier] = [];
        levels[tier].push(node);
      }
      clusters.push(levels);
    }
    return clusters;
  }

  function focus(path) {
    const index = indexPath(path);
    const ranks = levelsFor(index);
    const clusters = clustersFor(index, ranks);
    const depth = Math.max(0, ...ranks.values());
    const weights = clusters.map(levels => Math.max(1, ...levels.map(members => members.length)));
    const totalWeight = weights.reduce((total, value) => total + value, 0);
    const width = Math.max(820, depth * 99 + 150);
    const height = Math.max(510, totalWeight * 75 + 114);
    const points = new Map();
    const insets = {x:78, y:45};
    const span = Math.min(width - 2 * insets.x, Math.max(224, depth * 154));
    let yOffset = insets.y;

    for (const [clusterIndex, levels] of clusters.entries()) {
      const band = ((height - 2 * insets.y) * weights[clusterIndex]) / totalWeight;
      const middle = yOffset + band / 2 - 12;
      const localDepth = levels.length - 1;
      const laneOf = new Map();
      levels.forEach((members, col) => {
        members.sort((a, b) => {
          const upstream = id => {
            const known = [...index.prev.get(id)].filter(neighbor => laneOf.has(neighbor));
            return known.length ? known.reduce((sum, neighbor) => sum + laneOf.get(neighbor), 0) / known.length : 0;
          };
          return upstream(a) - upstream(b) || index.order.get(a) - index.order.get(b);
        });
        const spread = Math.min(118, band / (members.length + 0.42));
        const x = localDepth === 0 ? width / 2 : (width - span) / 2 + (col * span) / depth;
        const stagger = levels.length > 4 ? (col % 2 ? -21 : 19) : (col % 2 ? -10 : 12);
        for (const [row, id] of members.entries()) {
          const lane = row - (members.length - 1) / 2;
          const y = middle + lane * spread + stagger;
          const degree = index.neighbors.get(id).size;
          const r = Math.min(17, 10.5 + degree * 0.92);
          laneOf.set(id, lane);
          points.set(path.id + '/' + id, {x,y,r});
        }
      });
      yOffset += band;
    }
    return {width, height, hubs:[], points};
  }

  return {overview, focus};
})();
