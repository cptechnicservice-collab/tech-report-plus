import { X } from "lucide-react";
import { MenuOpcoes } from "@/components/MenuOpcoes";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";

export function MoreSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerContent className="mx-auto max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] max-w-lg overflow-hidden rounded-t-[1.75rem] bg-background">
        <DrawerHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 pb-3 pt-2 text-left">
          <div><DrawerTitle className="font-display text-xl font-bold">Mais</DrawerTitle><DrawerDescription className="sr-only">Aparência, cadastros, financeiro e aplicativo</DrawerDescription></div>
          <DrawerClose asChild><Button type="button" variant="ghost" size="icon" aria-label="Fechar mais opções"><X className="h-5 w-5" /></Button></DrawerClose>
        </DrawerHeader>
        <div data-vaul-no-drag className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(env(safe-area-inset-bottom),1.5rem)] pt-3"><MenuOpcoes onNavigate={() => onOpenChange(false)} /></div>
      </DrawerContent>
    </Drawer>
  );
}
