(* Gravitational forces and jerk use the same Plummer softening length. *)
Get[FileNameJoin[{DirectoryName[$InputFileName], "Forces.wl"}]];
Get[FileNameJoin[{DirectoryName[$InputFileName], "NBody.wl"}]];
BeginPackage["CMKit`Spatial`"];
BarnesHutForces::usage = "BarnesHutForces[m,q,g,eps,theta] gives monopole force rows.";
CutoffPairs::usage = "CutoffPairs[q,cutoff] gives unique one-based pairs at or below cutoff.";
GravityHermiteStep::usage = "GravityHermiteStep[m,q,v,h,g,eps] returns {positions,velocities}.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
positionsQ[q_] := MatrixQ[q,realQ] && Length[q] > 0 && 1 <= Length[First[q]] <= 3;
systemQ[m_,q_,g_,eps_] := positionsQ[q] && VectorQ[m,realQ] && Length[m] == Length[q] &&
  Min[m] > 0 && realQ[g] && g > 0 && realQ[eps] && eps >= 0;

tree[m_,q_,ids_,depth_] := Module[{axes,lo,hi,width,mid,bins,mass,centre},
  If[Length[ids] == 1 || depth >= 64, Return[leaf[ids]]];
  axes = Transpose[q[[ids]]]; lo = Min /@ axes; hi = Max /@ axes;
  width = Max[hi-lo];
  If[width == 0, Return[leaf[ids]]];
  mid = lo + (hi-lo)/2;
  bins = GatherBy[ids, Function[i,MapThread[GreaterEqual,{q[[i]],mid}]]];
  If[Length[bins] == 1, Return[leaf[ids]]];
  mass = Total[m[[ids]]]; centre = (m[[ids]]/mass).q[[ids]];
  branch[lo,hi,width,mass,centre,tree[m,q,#,depth+1]& /@ bins]
];

BarnesHutForces[m_,q_,g_,eps_:0,theta_:1/2] := Module[{root,force,visit},
  If[!systemQ[m,q,g,eps] || !realQ[theta] || theta < 0, Return[$Failed]];
  force[dr_,a_,b_] := Module[{f = CMKit`Forces`Gravity[dr,g,a,b,eps]},
    If[f === $Failed, Throw[$Failed], f["force"]]];
  If[theta == 0, Return[Catch[CMKit`NBody`PairForces[q,None,
    Function[{i,j,dr,dv},force[dr,m[[i]],m[[j]]]]]]]];
  root = tree[m,q,Range[Length[q]],0];
  visit[leaf[ids_],i_] := 0 q[[i]] + Total[Table[
    If[i == j, 0 q[[i]], force[q[[j]]-q[[i]],m[[i]],m[[j]]]],{j,ids}]];
  visit[branch[lo_,hi_,width_,mass_,centre_,children_],i_] := Module[{dr,inside},
    dr = centre-q[[i]]; inside = And @@ MapThread[LessEqual,{lo,q[[i]],hi}];
    If[!inside && width < theta Norm[dr], force[dr,m[[i]],mass],
      Total[visit[#,i]& /@ children]]];
  Catch[Table[visit[root,i],{i,Length[q]}]]
];

CutoffPairs[q_,cutoff_] := Module[{cells,offsets,cell,key,pairs},
  If[!positionsQ[q] || !realQ[cutoff] || cutoff <= 0, Return[$Failed]];
  cells[_List] := {};
  offsets = Tuples[{-1,0,1},Length[First[q]]];
  pairs = Reap[Do[
    cell = Floor[q[[j]]/cutoff/2];
    Do[key = cell+delta;
      Do[
        If[Norm[q[[j]]-q[[i]]] <= cutoff, Sow[{i,j}]], {i,cells[key]}],
      {delta,offsets}];
    cells[cell] = Append[cells[cell],j],
    {j,Length[q]}]][[2]];
  If[pairs === {},{},Sort[First[pairs]]]
];

rates[m_,q_,v_,g_,eps_] := Module[{a=0 q,jrk=0 q,dr,dv,r,u,slope,at,jt},
  Do[
    dr = q[[j]]-q[[i]]; dv = v[[j]]-v[[i]];
    r = Norm[Append[dr,eps]];
    If[r == 0, Throw[$Failed]];
    u = dr/r; slope = 3 u.dv;
    at = g u/r^2; jt = g (dv-u slope)/r^3;
    a[[i]] += m[[j]] at; a[[j]] -= m[[i]] at;
    jrk[[i]] += m[[j]] jt; jrk[[j]] -= m[[i]] jt,
    {i,Length[q]},{j,i+1,Length[q]}];
  {a,jrk}
];

GravityHermiteStep[m_,q_,v_,h_,g_,eps_:0] := Catch[Module[{a,j,qp,vp,b,l,after,next},
  If[!systemQ[m,q,g,eps] || !realQ[h] || !MatrixQ[v,realQ] ||
     Dimensions[v] != Dimensions[q], Throw[$Failed]];
  If[h == 0, Return[{q,v}]];
  {a,j} = rates[m,q,v,g,eps];
  qp = q + h (v + h (a/2 + h j/6)); vp = v + h (a + h j/2);
  {b,l} = rates[m,qp,vp,g,eps];
  after = v + h ((a+b)/2 + h (j-l)/12);
  next = q + h ((v+after)/2 + h (a-b)/12);
  If[MatrixQ[next,realQ] && MatrixQ[after,realQ], {next,after}, $Failed]
]];
End[];
EndPackage[];
