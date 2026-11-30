export const MANAGED_PUBLIC_NAVIGATION=['Memorial','EventGalleryPublic'];
export function canShowPublicNavigation(path, snapshot) {
  const page=String(path||'').split(/[?#]/)[0];
  return !MANAGED_PUBLIC_NAVIGATION.includes(page) || snapshot?.[page]===true;
}
export function filterNavigation(items, canShow) {
  return items.flatMap(item=>{
    if(item.path && !canShow(item.path))return [];
    if(!item.children)return [item];
    const children=filterNavigation(item.children,canShow);
    return children.length?[{...item,children}]:[];
  });
}
