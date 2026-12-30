// Absolute floors in each field's native units. The relative allowance is
// dimensionless. See docs/gpu-parity.md for calibration and limitations.
const floors = {
  nbody:2e-5, boris:1e-4, bottle3d:1e-4, particle:1e-5, flow2d:5e-6,
  hybrid2d:2e-5, lattice2d:2e-5, lattice3d:2e-5, shallow:1e-5,
  euler:2e-5, chain:2e-5, rigid:3e-5, deformable:2e-5,
};

function sequence(x) {
  return Array.isArray(x) || (ArrayBuffer.isView(x) && Number.isSafeInteger(x.length));
}

/** Compare two snapshots at the same tick, independently of how they were
 * computed. Report the path of the largest tolerance-normalised error. */
export function compareSimulationStates(kind,reference,actual,{ absolute, relative } = {}) {
  if (typeof kind !== 'string' || !Object.hasOwn(floors,kind)) throw new RangeError('Unknown simulation kind');
  for (const x of [absolute,relative]) {
    if (x !== undefined && (!Number.isFinite(x) || x < 0)) throw new RangeError('Invalid parity tolerance');
  }
  const result = { ok:true,field:'',maxError:0,maxRatio:0,compared:0 };
  const base = floors[kind], rel = 2e-5;
  // Structural faults cannot be compared numerically. Stop at the first
  // missing or malformed field, preserving the count of completed checks.
  function invalid(path) {
    result.ok = false;
    result.field = path;
    result.maxError = result.maxRatio = Infinity;
    throw result;
  }
  function compare(path,a,b,floor = base,scale = rel,index) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) invalid(index === undefined ? path : `${path}[${index}]`);
    result.compared++;
    if (a === b) return;
    const error = Math.abs(a-b);
    const limit = (absolute ?? floor)+(relative ?? scale)*Math.max(Math.abs(a),Math.abs(b));
    const ratio = error/limit;
    if (!Number.isFinite(error)) invalid(index === undefined ? path : `${path}[${index}]`);
    result.maxError = Math.max(result.maxError,error);
    if (ratio > result.maxRatio) {
      result.maxRatio = ratio;
      result.field = index === undefined ? path : `${path}[${index}]`;
      result.ok = ratio <= 1;
    }
  }
  function length(path,a,b,n) {
    if (!sequence(a) || !sequence(b) || a.length !== b.length || (n !== undefined && a.length !== n)) {
      invalid(path);
    }
    return a.length;
  }
  function array(path,a,b,n,floor,exact = false) {
    n = length(path,a,b,n);
    for (let i=0; i<n; i++) {
      if (exact && (!Number.isSafeInteger(a[i]) || a[i] !== b[i])) invalid(`${path}[${i}]`);
      compare(path,a[i],b[i],floor,rel,i);
    }
    return n;
  }
  function rows(key,n,d,floor) {
    const a = reference[key], b = actual[key];
    n = length(key,a,b,n);
    if (!n || !d) invalid(key);
    for (let i=0; i<n; i++) array(`${key}[${i}]`,a[i],b[i],d,floor);
    return n;
  }
  function scalars(keys,floor) {
    for (const k of keys) compare(k,reference[k],actual[k],floor);
  }
  function vectors(keys,n,floor) {
    for (const k of keys) array(k,reference[k],actual[k],n,floor);
  }
  function present(key) {
    if ((reference[key] === null) !== (actual[key] === null) ||
        reference[key] === undefined || actual[key] === undefined) invalid(key);
    return reference[key] !== null;
  }
  function rigid(path,a,b,bottle = false) {
    array(path+'.velocity',a?.velocity,b?.velocity,3,bottle ? 2e-3 : base);
    array(path+'.omega',a.omega,b.omega,3,bottle ? 0.015 : base);
    const key = path+'.orientation', q = a.orientation, r = b.orientation;
    length(key,q,r,4);
    // Choose the nearer point on the unit sphere. q and -q are the same rotation.
    let dot = 0;
    for (let i=0; i<4; i++) {
      if (!Number.isFinite(q[i]) || !Number.isFinite(r[i])) invalid(`${key}[${i}]`);
      dot += q[i]*r[i];
    }
    for (let i=0; i<4; i++) compare(key,q[i],dot < 0 ? -r[i] : r[i],bottle ? 2e-4 : base,rel,i);
  }
  function cells(three = false) {
    let n = 1;
    for (const k of (three ? ['nx','ny','nz'] : ['nx','ny'])) {
      const size = reference[k];
      if (!Number.isSafeInteger(size) || size < 1 || size !== actual[k]) invalid(k);
      n *= size;
      result.compared++;
    }
    return n;
  }
  function mac(a,b,n,prefix,pressure) {
    array(prefix+'fluid',a?.fluid,b?.fluid,n,0,true);
    array(prefix+'u',a.u,b.u,n+reference.ny);
    array(prefix+'v',a.v,b.v,n+reference.nx);
    array(prefix+'pressure',a.pressure,b.pressure,n,pressure);
    compare(prefix+'maxDivergence',a.maxDivergence,b.maxDivergence,5e-5);
  }

  try {
    const a = reference, b = actual;
    if (kind === 'lattice2d' || kind === 'lattice3d') {
      if (!Number.isSafeInteger(a?.time) || a.time !== b?.time) invalid('time');
    }
    compare('time',a?.time,b?.time,0,1e-10);
    switch (kind) {
      case 'nbody':
      case 'boris': {
        const d = a.q?.[0]?.length;
        if (![1,2,3].includes(d) || (kind === 'boris' && d !== 3)) invalid('q');
        const n = rows('q',undefined,d);
        rows('v',n,d);
        break;
      }
      case 'bottle3d': {
        const { body,particles,totals } = a;
        scalars(['spacing','volume']);
        rows('profile',undefined,2);
        rigid('body',body,b.body,true);
        array('body.position',body.position,b.body.position,3);
        array('body.inertia',body.inertia,b.body.inertia,3);
        compare('body.mass',body.mass,b.body.mass);
        compare('particles.mass',particles?.mass,b.particles?.mass);
        const n = particles.x?.length;
        for (const k of ['x','y','z','vx','vy','vz']) {
          array('particles.'+k,particles[k],b.particles[k],n,k.length === 1 ? base : 2e-3);
        }
        for (const k of ['mass','kinetic','potential']) compare('totals.'+k,totals?.[k],b.totals?.[k]);
        for (const k of ['centre','momentum','angularMomentum']) array('totals.'+k,totals[k],b.totals[k],3);
        if (typeof a.contact !== 'boolean' || a.contact !== b.contact) invalid('contact');
        result.compared++;
        if (present('firstImpact')) {
          rigid('firstImpact',a.firstImpact,b.firstImpact,true);
          compare('firstImpact.time',a.firstImpact.time,b.firstImpact.time,1e-3);
        }
        break;
      }
      case 'particle': {
        const d = a.positions?.[0]?.length;
        if (d !== 2 && d !== 3) invalid('positions');
        const n = rows('positions',undefined,d);
        rows('velocities',n,d,1e-4);
        scalars(['particleMass','mass','kineticEnergy','maxCompression']);
        scalars(['maxCompressionRate'],0.005);
        vectors(['centre','momentum','wallImpulse'],d);
        vectors(['angularMomentum'],3);
        vectors(['densities','compressionRate'],n,0.005);
        break;
      }
      case 'flow2d': {
        const n = cells();
        scalars(['dx','dy','dyeMass','kineticEnergy']);
        vectors(['dye'],n);
        mac(a,b,n,'',0.001);
        break;
      }
      case 'hybrid2d': {
        const n = cells(), count = rows('positions',undefined,2,2e-6);
        rows('velocities',count,2);
        if (present('affine')) rows('affine',count,4,2e-4);
        scalars(['dx','dy','mass','angularMomentum','kineticEnergy']);
        vectors(['momentum'],2);
        if (present('grid')) {
          mac(a.grid,b.grid,n,'grid.',0.1);
          for (const k of ['time','dt']) compare('grid.'+k,a.grid[k],b.grid[k],0,1e-10);
        }
        break;
      }
      case 'lattice2d':
      case 'lattice3d': {
        const three = kind === 'lattice3d', n = cells(three);
        array('solid',a.solid,b.solid,n,0,true);
        vectors(['density','pressure','u','v'],n);
        vectors(['momentum'],three ? 3 : 2);
        scalars(['mass','kinematicViscosity','maxMach']);
        if (three) {
          vectors(['w','eddyViscosity'],n);
          scalars(['kineticEnergy']);
        } else vectors(['obstacleForce'],2);
        break;
      }
      case 'shallow': {
        vectors(['depth','bed','u','v'],cells());
        vectors(['momentum'],2);
        scalars(['dx','dy','volume','energy','maxFroude']);
        break;
      }
      case 'euler': {
        const n = cells(true);
        array('solid',a.solid,b.solid,n,0,true);
        vectors(['density','u','v','w','pressure','energy'],n);
        vectors(['momentum'],a.nz > 1 ? 3 : a.ny > 1 ? 2 : 1);
        scalars(['dx','dy','dz','mass','totalEnergy','maxMach']);
        break;
      }
      case 'chain': {
        const n = array('x',a.x,b.x);
        if (!n) invalid('x');
        vectors(['v'],n);
        scalars(['kinetic','potential','energy','modifiedEnergy']);
        break;
      }
      case 'rigid': {
        const n = length('bodies',a.bodies,b.bodies);
        if (!n) invalid('bodies');
        for (let i=0; i<n; i++) {
          const key = `bodies[${i}]`, x = a.bodies[i], y = b.bodies[i];
          rigid(key,x,y);
          array(key+'.position',x.position,y.position,3);
        }
        vectors(['momentum','angularMomentum'],3);
        scalars(['kineticEnergy','maxAnchorError','maxVelocityError','maxAxisError','maxAxisRateError']);
        break;
      }
      case 'deformable': {
        const n = rows('positions',undefined,3);
        rows('velocities',n,3,5e-4);
        vectors(['masses'],n);
        array('pinned',a.pinned,b.pinned,undefined,0,true);
        vectors(['lengths','areas','volumes']);
        vectors(['momentum','angularMomentum'],3);
        scalars(['dt','kineticEnergy','elasticEnergy']);
        for (const k of ['distance','area','volume','plane']) compare('maxError.'+k,a.maxError?.[k],b.maxError?.[k]);
        break;
      }
    }
  } catch (error) {
    if (error !== result) throw error;
  }
  return result;
}
