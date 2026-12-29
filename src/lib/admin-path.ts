/** Every admin page, the login page included. */
export function isAdminPath(pathname: string) {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
/** /admin and its children (including .rsc variants), except the public login page. */
export function isProtectedAdminPath(pathname: string) {
  const path = pathname.replace(/\.rsc$/, "").replace(/\/+$/, "") || "/";
  return (
    (path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/login"
  );
}
