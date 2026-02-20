import React from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { Ship, Anchor, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function PageNotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#0a0e1a]">
      <div className="text-center max-w-md">
        <div className="w-20 h-20 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto mb-6">
          <Ship className="w-10 h-10 text-cyan-400/50" />
        </div>
        <h1 className="text-5xl font-extrabold text-white mb-2">404</h1>
        <p className="text-lg text-slate-400 mb-1">Ship Not Found</p>
        <p className="text-sm text-slate-500 mb-8">
          This sector of the ocean is uncharted. The fleet you're looking for has gone dark.
        </p>
        <Link to={createPageUrl("Lobby")}>
          <Button className="bg-gradient-to-r from-cyan-500 to-blue-600 text-white">
            <Anchor className="w-4 h-4 mr-2" />
            Return to Lobby
          </Button>
        </Link>
      </div>
    </div>
  );
}