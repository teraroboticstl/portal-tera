import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/api/supabaseClient';
import {MANAGED_PUBLIC_NAVIGATION,canShowPublicNavigation} from './navigationVisibility';
export const PUBLIC_NAVIGATION_QUERY=['public-navigation-visibility'];
export function usePublicNavigation(){
 const query=useQuery({queryKey:PUBLIC_NAVIGATION_QUERY,queryFn:async()=>{
  const {data,error}=await supabase.rpc('portal_public_navigation');
  if(error||!MANAGED_PUBLIC_NAVIGATION.every(page=>typeof data?.[page]==='boolean'))throw Error('Não foi possível consultar o menu.');
  return data;
 },staleTime:0,refetchInterval:30000,refetchOnWindowFocus:'always',retry:false});
 const snapshot=query.isError?null:query.data;
 return {canShow:page=>canShowPublicNavigation(page,snapshot)};
}
