import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, apiUrl, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

/**
 * F6-12: CRUD de usuarios para el rol admin de la aplicación.
 * - Listar/editar (rol, nombre, activo): SDK normal (updateRule admite admin).
 * - Crear y resetear contraseña: endpoints server-side (users.createRule=null
 *   impide crear desde el SDK; ver backend/pb_hooks/main.pb.js).
 */
interface User {
  id: string;
  email: string;
  name: string;
  rol: "operador" | "calidad" | "supervisor" | "admin";
  activo: boolean;
}

const ROLES = ["operador", "calidad", "supervisor", "admin"] as const;

export function Usuarios() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [pwUser, setPwUser] = useState<User | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const admin = isAdmin();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("users").getFullList<User>({ sort: "+name" });
        if (alive) setItems(r);
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  async function toggleActivo(u: User) {
    const accion = u.activo ? t("usuarios.desactivar") : t("usuarios.activar");
    if (!(await confirm({
      titulo: t("usuarios.confirmEstadoTitulo"),
      mensaje: t("usuarios.confirmEstadoMensaje", { accion: accion.toLowerCase(), name: u.name }),
      confirmar: accion,
      peligro: u.activo,
    }))) return;
    try {
      await pb.collection("users").update(u.id, { activo: !u.activo });
      success(t("usuarios.estadoActualizado", { name: u.name }));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  if (!admin) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("usuarios.titulo")} subtitle={t("usuarios.subtitulo")} />
        <div className="card p-8 text-center text-ink-500 text-[13px]">{t("usuarios.soloAdmin")}</div>
      </div>
    );
  }

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("usuarios.titulo")}
        subtitle={t("usuarios.subtitulo")}
        count={items.length}
        countLabel={t("usuarios.countLabel", { count: items.length })}
        actions={<button onClick={() => setEditing("new")} className="btn-navy btn-touch">{t("usuarios.nuevo")}</button>}
      />

      {error && <div className="text-[12px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mb-3">{error}</div>}

      {items.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">{t("usuarios.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("usuarios.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("common.name")}</th>
                <th>{t("usuarios.thEmail")}</th>
                <th>{t("usuarios.thRol")}</th>
                <th>{t("common.status")}</th>
                <th className="w-40"></th>
              </tr>
            </thead>
            <tbody>
              {items.map(u => (
                <tr key={u.id}>
                  <td className="text-navy font-medium">{u.name}</td>
                  <td className="font-mono text-[11px]">{u.email}</td>
                  <td>{t(`roles.${u.rol}`)}</td>
                  <td>
                    <span className={u.activo ? "tag-green" : "tag-gray"}>
                      {u.activo ? t("common.active") : t("common.inactive")}
                    </span>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <button onClick={() => setEditing(u)} className="btn-white text-[11px] mr-1">{t("common.edit")}</button>
                    <button onClick={() => setPwUser(u)} className="btn-white text-[11px] mr-1">{t("usuarios.contrasena")}</button>
                    <button onClick={() => toggleActivo(u)} className="btn-ghost text-[11px]">
                      {u.activo ? t("usuarios.desactivar") : t("usuarios.activar")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <UsuarioForm
          usuario={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
      {pwUser && (
        <PasswordForm usuario={pwUser} onClose={() => setPwUser(null)} onSaved={() => setPwUser(null)} />
      )}
    </div>
  );
}

function UsuarioForm({ usuario, onClose, onSaved }: { usuario: User | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const esNuevo = !usuario;
  const [name, setName] = useState(usuario?.name ?? "");
  const [email, setEmail] = useState(usuario?.email ?? "");
  const [rol, setRol] = useState<User["rol"]>(usuario?.rol ?? "operador");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null);
    try {
      if (esNuevo) {
        // Endpoint server-side: el SDK no puede crear users (createRule=null).
        const res = await fetch(apiUrl("/api/wms/users/create"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
          body: JSON.stringify({ email, name, rol, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        success(t("usuarios.creado", { name }));
      } else {
        await pb.collection("users").update(usuario.id, { name, rol });
        success(t("usuarios.actualizado", { name }));
      }
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal title={esNuevo ? t("usuarios.nuevoTitulo") : t("usuarios.editarTitulo")} onClose={onClose}>
      <form id="user-form" onSubmit={submit} className="space-y-3">
        <label className="field">
          <span className="field-label">{t("common.name")}</span>
          <input required value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t("usuarios.thEmail")}</span>
          <input type="email" required disabled={!esNuevo} value={email} onChange={e => setEmail(e.target.value)} />
          {!esNuevo && <span className="text-[10px] text-ink-500 mt-1 block">{t("usuarios.emailNoEditable")}</span>}
        </label>
        <label className="field">
          <span className="field-label">{t("usuarios.thRol")}</span>
          <select value={rol} onChange={e => setRol(e.target.value as User["rol"])}>
            {ROLES.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
          </select>
        </label>
        {esNuevo && (
          <label className="field">
            <span className="field-label">{t("usuarios.contrasenaInicial")}</span>
            <input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder={t("usuarios.minimo8")} />
          </label>
        )}
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost btn-touch">{t("common.cancel")}</button>
        <button form="user-form" type="submit" disabled={saving} className="btn-navy btn-touch">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
    </Modal>
  );
}

function PasswordForm({ usuario, onClose, onSaved }: { usuario: User; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null);
    try {
      const res = await fetch(apiUrl("/api/wms/users/set-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ id: usuario.id, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      success(t("usuarios.contrasenaCambiada", { name: usuario.name }));
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal title={t("usuarios.contrasenaTitulo", { name: usuario.name })} onClose={onClose} size="sm">
      <form id="pw-form" onSubmit={submit} className="space-y-3">
        <label className="field">
          <span className="field-label">{t("usuarios.contrasenaNueva")}</span>
          <input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder={t("usuarios.minimo8")} autoFocus />
        </label>
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost btn-touch">{t("common.cancel")}</button>
        <button form="pw-form" type="submit" disabled={saving} className="btn-navy btn-touch">
          {saving ? t("common.saving") : t("usuarios.cambiarContrasena")}
        </button>
      </div>
    </Modal>
  );
}
