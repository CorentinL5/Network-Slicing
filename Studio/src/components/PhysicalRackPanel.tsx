import { useState, type FormEvent } from "react";
import type { Topology } from "../network/projects.ts";
import {
  emptyPhysical,
  media,
  summarizePhysical,
  type Medium,
  type PhysicalPlan,
  type PortProfile,
  type RackAsset,
} from "../network/physical.ts";
import "./PhysicalRackPanel.css";
const mediumLabels: Record<Medium, string> = {
  copper: "Cuivre",
  fiber: "Fibre",
  dac: "DAC",
};
const assetLabels: Record<RackAsset["kind"], string> = {
  "patch-panel": "Panneau de brassage",
  ups: "Onduleur",
  shelf: "Étagère",
  "cable-management": "Guide-câbles",
};

export function PhysicalRackPanel({
  topology,
  change,
}: {
  topology: Topology;
  change: (topology: Topology) => void;
}) {
  const plan = topology.physical ?? emptyPhysical();
  const summary = summarizePhysical(topology);
  const [rackId, setRackId] = useState("");
  const [nodeId, setNodeId] = useState("");
  const [portName, setPortName] = useState("");
  const [edgeId, setEdgeId] = useState("");
  const rack = plan.racks.find((r) => r.id === rackId) ?? plan.racks[0];
  const node = topology.nodes.find((n) => n.id === nodeId) ?? topology.nodes[0];
  const port =
    node?.data.ports.find((p) => p.name === portName) ?? node?.data.ports[0];
  const edge = topology.edges.find((e) => e.id === edgeId) ?? topology.edges[0];
  const placement = plan.placements.find((p) => p.nodeId === node?.id);
  const profile = plan.ports.find(
    (p) => p.nodeId === node?.id && p.port === port?.name,
  );
  const cable = plan.cables.find((c) => c.edgeId === edge?.id);
  const budget = plan.power.find((p) => p.nodeId === node?.id);
  const update = (patch: Partial<PhysicalPlan>) =>
    change({ ...topology, physical: { ...plan, ...patch } });
  const submit =
    (fn: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      fn(new FormData(event.currentTarget));
    };
  const host = (id: string) =>
    topology.nodes.find((n) => n.id === id)?.data.hostname ?? id;
  const site = (id?: string) =>
    topology.sites?.find((s) => s.id === id)?.name ?? "Sans site";
  const optionalWatts = (value: FormDataEntryValue | null) =>
    value === null || value === "" ? undefined : Number(value);
  const rackOptions = (siteId?: string) =>
    plan.racks.filter((r) => r.siteId === siteId);
  return (
    <section className="physical-panel" aria-label="Planification physique">
      <p>
        Les données restent déclaratives. Les supports et budgets inconnus
        demandent une vérification sur site.
      </p>
      <details open>
        <summary>Baies et élévation</summary>
        <form
          onSubmit={submit((d) => {
            const id = crypto.randomUUID();
            update({
              racks: [
                ...plan.racks,
                {
                  id,
                  name: String(d.get("name")).trim(),
                  sizeU: Number(d.get("size")),
                  ...(d.get("site") ? { siteId: String(d.get("site")) } : {}),
                },
              ],
            });
            setRackId(id);
          })}
        >
          <label>
            Nom{" "}
            <input name="name" required maxLength={128} pattern=".*[^ ].*" />
          </label>
          <label>
            Capacité U{" "}
            <input
              name="size"
              type="number"
              min="6"
              max="48"
              defaultValue="42"
              required
            />
          </label>
          <label>
            Site{" "}
            <select name="site">
              <option value="">Sans site</option>
              {topology.sites?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button>Ajouter une baie</button>
        </form>
        {rack && (
          <>
            <label>
              Baie{" "}
              <select
                value={rack.id}
                onChange={(e) => setRackId(e.target.value)}
              >
                {plan.racks.map((r) => (
                  <option key={r.id} value={r.id}>
                    {site(r.siteId)} · {r.name}
                  </option>
                ))}
              </select>
            </label>
            <form
              key={rack.id + rack.name + rack.sizeU}
              onSubmit={submit((d) =>
                update({
                  racks: plan.racks.map((r) =>
                    r.id === rack.id
                      ? {
                          ...r,
                          name: String(d.get("name")).trim(),
                          sizeU: Number(d.get("size")),
                        }
                      : r,
                  ),
                }),
              )}
            >
              <label>
                Nom{" "}
                <input
                  name="name"
                  required
                  maxLength={128}
                  pattern=".*[^ ].*"
                  defaultValue={rack.name}
                />
              </label>
              <label>
                Capacité U{" "}
                <input
                  name="size"
                  type="number"
                  min="6"
                  max="48"
                  required
                  defaultValue={rack.sizeU}
                />
              </label>
              <button>Modifier</button>
              <button
                type="button"
                onClick={() =>
                  update({
                    racks: plan.racks.filter((r) => r.id !== rack.id),
                    placements: plan.placements.filter(
                      (p) => p.rackId !== rack.id,
                    ),
                  })
                }
              >
                Supprimer la baie
              </button>
            </form>
            <div className="physical-elevation">
              {Array.from({ length: rack.sizeU }, (_, i) => rack.sizeU - i).map(
                (u) => {
                  const occupants = [
                    ...plan.placements
                      .filter(
                        (p) =>
                          p.rackId === rack.id &&
                          u >= p.bottomU &&
                          u < p.bottomU + p.heightU,
                      )
                      .map((p) => host(p.nodeId)),
                    ...(plan.assets ?? [])
                      .filter(
                        (a) =>
                          a.rackId === rack.id &&
                          u >= a.bottomU &&
                          u < a.bottomU + a.heightU,
                      )
                      .map((a) => a.name),
                  ];
                  return (
                    <div
                      key={u}
                      className={
                        occupants.length > 1
                          ? "physical-overlap"
                          : occupants.length
                            ? "physical-occupied"
                            : ""
                      }
                    >
                      <span>U{u}</span>
                      {occupants.join(" / ") || "Libre"}
                    </div>
                  );
                },
              )}
            </div>
            <h3>Équipements passifs et alimentation</h3>
            <form
              onSubmit={submit((d) =>
                update({
                  assets: [
                    ...(plan.assets ?? []),
                    {
                      id: crypto.randomUUID(),
                      rackId: rack.id,
                      name: String(d.get("name")).trim(),
                      kind: String(d.get("kind")) as RackAsset["kind"],
                      bottomU: Number(d.get("bottom")),
                      heightU: Number(d.get("height")),
                    },
                  ],
                }),
              )}
            >
              <label>
                Nom
                <input
                  name="name"
                  required
                  maxLength={128}
                  pattern=".*[^ ].*"
                />
              </label>
              <label>
                Type
                <select name="kind">
                  {Object.entries(assetLabels).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                U inférieur
                <input
                  name="bottom"
                  type="number"
                  min="1"
                  max="48"
                  defaultValue="1"
                  required
                />
              </label>
              <label>
                Hauteur U
                <input
                  name="height"
                  type="number"
                  min="1"
                  max="48"
                  defaultValue="1"
                  required
                />
              </label>
              <button type="submit">Ajouter dans la baie</button>
            </form>
            {(plan.assets ?? [])
              .filter((a) => a.rackId === rack.id)
              .map((a) => (
                <p key={a.id}>
                  {a.name} · {assetLabels[a.kind]} · U{a.bottomU}–
                  {a.bottomU + a.heightU - 1}{" "}
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        assets: (plan.assets ?? []).filter(
                          (item) => item.id !== a.id,
                        ),
                      })
                    }
                  >
                    Retirer
                  </button>
                </p>
              ))}
          </>
        )}
      </details>
      <details>
        <summary>Équipement, ports et alimentation</summary>
        {node && (
          <>
            <label>
              Équipement{" "}
              <select
                value={node.id}
                onChange={(e) => {
                  setNodeId(e.target.value);
                  setPortName("");
                }}
              >
                {topology.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.data.hostname} · {site(n.data.siteId)}
                  </option>
                ))}
              </select>
            </label>
            <form
              key={node.id + JSON.stringify(placement)}
              onSubmit={submit((d) => {
                const rackId = String(d.get("rack"));
                if (!rackId) return;
                update({
                  placements: [
                    ...plan.placements.filter((p) => p.nodeId !== node.id),
                    {
                      nodeId: node.id,
                      rackId,
                      bottomU: Number(d.get("bottom")),
                      heightU: Number(d.get("height")),
                    },
                  ],
                });
              })}
            >
              <label>
                Baie{" "}
                <select
                  name="rack"
                  required
                  defaultValue={placement?.rackId ?? ""}
                >
                  <option value="">Choisir</option>
                  {rackOptions(node.data.siteId).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                U inférieur{" "}
                <input
                  name="bottom"
                  type="number"
                  min="1"
                  max="48"
                  required
                  defaultValue={placement?.bottomU ?? 1}
                />
              </label>
              <label>
                Hauteur U{" "}
                <input
                  name="height"
                  type="number"
                  min="1"
                  max="48"
                  required
                  defaultValue={placement?.heightU ?? 1}
                />
              </label>
              <button>Placer</button>
              {placement && (
                <button
                  type="button"
                  onClick={() =>
                    update({
                      placements: plan.placements.filter(
                        (p) => p.nodeId !== node.id,
                      ),
                    })
                  }
                >
                  Retirer
                </button>
              )}
            </form>
            <form
              key={node.id + ":" + String(budget?.watts)}
              onSubmit={submit((d) =>
                update({
                  power: [
                    ...plan.power.filter((p) => p.nodeId !== node.id),
                    { nodeId: node.id, watts: Number(d.get("watts")) },
                  ],
                }),
              )}
            >
              <label>
                Budget PoE total (W){" "}
                <input
                  name="watts"
                  type="number"
                  min="0"
                  max="100000"
                  step="any"
                  required
                  defaultValue={budget?.watts ?? ""}
                />
              </label>
              <button>Enregistrer le budget</button>
              {budget && (
                <button
                  type="button"
                  onClick={() =>
                    update({
                      power: plan.power.filter((p) => p.nodeId !== node.id),
                    })
                  }
                >
                  Marquer inconnu
                </button>
              )}
            </form>
            {port && (
              <>
                <label>
                  Port{" "}
                  <select
                    value={port.name}
                    onChange={(e) => setPortName(e.target.value)}
                  >
                    {node.data.ports.map((p) => (
                      <option key={p.name}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <form
                  key={node.id + port.name + JSON.stringify(profile)}
                  onSubmit={submit((d) => {
                    const selected = d.getAll("media") as Medium[];
                    if (!selected.length) return;
                    const entry: PortProfile = {
                      nodeId: node.id,
                      port: port.name,
                      media: selected,
                      poeMaxWatts: optionalWatts(d.get("max")),
                      drawWatts: optionalWatts(d.get("draw")),
                    };
                    update({
                      ports: [
                        ...plan.ports.filter(
                          (p) => p.nodeId !== node.id || p.port !== port.name,
                        ),
                        entry,
                      ],
                    });
                  })}
                >
                  <fieldset>
                    <legend>Supports compatibles</legend>
                    {media.map((m) => (
                      <label key={m}>
                        <input
                          type="checkbox"
                          name="media"
                          value={m}
                          defaultChecked={profile?.media.includes(m)}
                        />
                        {mediumLabels[m]}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    PoE fourni max (W){" "}
                    <input
                      name="max"
                      type="number"
                      min="0"
                      max="100000"
                      step="any"
                      defaultValue={profile?.poeMaxWatts ?? ""}
                    />
                  </label>
                  <label>
                    PoE consommé (W){" "}
                    <input
                      name="draw"
                      type="number"
                      min="0"
                      max="100000"
                      step="any"
                      defaultValue={profile?.drawWatts ?? ""}
                    />
                  </label>
                  <button>Enregistrer le port</button>
                  {profile && (
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          ports: plan.ports.filter((p) => p !== profile),
                        })
                      }
                    >
                      Effacer
                    </button>
                  )}
                </form>
              </>
            )}
          </>
        )}
      </details>
      <details>
        <summary>Câbles</summary>
        {edge && (
          <>
            <label>
              Lien logique{" "}
              <select
                value={edge.id}
                onChange={(e) => setEdgeId(e.target.value)}
              >
                {topology.edges.map((e) => (
                  <option key={e.id} value={e.id}>
                    {host(e.source)} {e.sourceHandle} ↔ {host(e.target)}{" "}
                    {e.targetHandle}
                  </option>
                ))}
              </select>
            </label>
            <form
              key={edge.id + String(cable?.medium)}
              onSubmit={submit((d) =>
                update({
                  cables: [
                    ...plan.cables.filter((c) => c.edgeId !== edge.id),
                    { edgeId: edge.id, medium: d.get("medium") as Medium },
                  ],
                }),
              )}
            >
              <label>
                Support{" "}
                <select name="medium" defaultValue={cable?.medium ?? "copper"}>
                  {media.map((m) => (
                    <option key={m} value={m}>
                      {mediumLabels[m]}
                    </option>
                  ))}
                </select>
              </label>
              <button>Enregistrer le câble</button>
              {cable && (
                <button
                  type="button"
                  onClick={() =>
                    update({
                      cables: plan.cables.filter((c) => c.edgeId !== edge.id),
                    })
                  }
                >
                  Effacer
                </button>
              )}
            </form>
          </>
        )}
      </details>
      <h3>Contrôles physiques</h3>
      <p>{summary.uncabledEdges} lien(s) sans câble déclaré.</p>
      {summary.racks.map((r) => (
        <p key={r.id}>
          {r.name} · {r.usedU}/{r.sizeU} U occupées
        </p>
      ))}
      {summary.power.map((p) => (
        <p key={p.nodeId}>
          {host(p.nodeId)} · {p.knownDraw} W connus / {p.budget ?? "?"} W{" "}
          {p.complete ? "" : "· données incomplètes"}
        </p>
      ))}
      <ul>
        {summary.issues.map((i, index) => (
          <li key={index}>{i.message}</li>
        ))}
      </ul>
    </section>
  );
}
