(* Point particle in [-1,1]^2 with a central circular obstacle. SI units. *)
BeginPackage["CMKit`Billiards`"];
NextCollision::usage = "NextCollision[{x,y,vx,vy},r] returns the time, outgoing state and kind of the next collision.";
BilliardAt::usage = "BilliardAt[state,time,r] propagates for time seconds, including impacts at the endpoint.";
BilliardSensitivity::usage = "BilliardSensitivity[state,nearby,time,r] gives the finite-time log separation growth rate.";
Begin["`Private`"];
tol = 64 $MachineEpsilon;
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
validQ[state_,r_] := Module[{x,y,u,v,q,w},
  If[!ListQ[state] || Length[state] != 4 || !VectorQ[state,realQ] || !realQ[r], Return[False]];
  {x,y,u,v} = state; q = Norm[{x,y}]; w = Norm[{u,v}];
  TrueQ[0 <= r < 1 && w > 0 && Max[Abs[x],Abs[y]] <= 1 && q >= r (1-tol) &&
    !(Abs[x] == 1 && x u > 0) && !(Abs[y] == 1 && y v > 0) &&
    !(q <= r && x u + y v < -tol r w)]
];
event[t_,state_,kind_] := If[realQ[t] && TrueQ[t > 0] && VectorQ[state,realQ],
  <|"time" -> t, "state" -> state, "kind" -> kind|>, $Failed];

NextCollision[state_,r_] := Module[
  {x,y,u,v,w,a,b,dx,dy,wall,p,offset,z,c,q,d,nx,ny,corner,hx,hy},
  If[!validQ[state,r], Return[$Failed]];
  {x,y,u,v} = state; w = Norm[{u,v}]; {a,b} = {u,v}/w;
  dx = If[a == 0, Infinity, (Sign[a] - x)/a];
  dy = If[b == 0, Infinity, (Sign[b] - y)/b];
  wall = Min[dx,dy];
  (* Project the centre onto the ray and rationalise the short root. *)
  p = -x a - y b; offset = y a - x b;
  If[p > 0 && Abs[offset] < r (1-tol),
    z = offset/r; c = Sqrt[(1-z) (1+z)]; q = Norm[{x,y}];
    d = (q-r) ((q+r)/(p+r c));
    If[d < wall,
      nx = -c a - z b; ny = -c b + z a;
      Return[event[d/w,{r nx,r ny,w (a + 2 c nx),w (b + 2 c ny)},"disc"]]
    ]
  ];
  corner = Abs[dx-dy] <= tol Max[1,wall];
  hx = dx == wall || corner; hy = dy == wall || corner;
  event[wall/w,{If[hx,Sign[a],x + wall a],If[hy,Sign[b],y + wall b],
    If[hx,-u,u],If[hy,-v,v]}, Which[corner,"corner",hx,"x",True,"y"]]
];

BilliardAt[state_,time_,r_] := Module[{s=N[state],t=N[time],hit,h,n=0},
  If[!validQ[state,r] || !realQ[time] || time < 0, Return[$Failed]];
  While[t > 0,
    hit = NextCollision[s,N[r]];
    If[hit === $Failed, s = $Failed; Break[]];
    h = hit["time"];
    If[t < h (1-tol), s = s + t {s[[3]],s[[4]],0,0}; Break[]];
    If[n >= 100000 || SameQ[t-h,t], s = $Failed; Break[]];
    s = hit["state"]; t -= h; n++
  ];
  s
];
BilliardSensitivity[state_,nearby_,time_,r_] := Module[{d0,d1,x,y},
  If[!validQ[state,r] || !validQ[nearby,r] || !realQ[time] || time <= 0, Return[$Failed]];
  d0 = Norm[state-nearby];
  If[!TrueQ[d0 > 0], Return[$Failed]];
  x = BilliardAt[state,time,r]; y = BilliardAt[nearby,time,r];
  If[x === $Failed || y === $Failed, Return[$Failed]];
  d1 = Norm[x-y];
  If[TrueQ[d1 > 0], (Log[d1] - Log[d0])/time, $Failed]
];
End[];
EndPackage[];
