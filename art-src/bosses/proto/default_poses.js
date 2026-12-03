(()=>{const arm=[-0.09,-0.3,0.04],bl=[0.6,-0.14,0.4];const qU=A(arm,[-0.3,1,0.15]),qC=A(arm,[0.2,-0.6,0.9]);
return {idle:{}, raise:{armR:qU,weapon:L(qU,bl,[-0.1,1,0.3]),armL:E(-0.25,0,-0.1),torso:E(-0.08,0,0.1),head:E(-0.05,0,0.05)},
 chop:{armR:qC,weapon:L(qC,bl,[0.3,-0.8,0.6]),armL:E(0.3,0,0.15),torso:E(0.25,0,-0.15),head:E(0.15,0,-0.1),legR:E(-0.1,0,0),legL:E(0.1,0,0)},
 hit:{torso:E(-0.3,0,0.08),head:E(-0.35,0,0),armR:E(-0.5,0,-0.3),armL:E(-0.5,0,0.3),legL:E(0.2,0,0)}}})()
