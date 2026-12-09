// Rede do formulário público aberta nesta página (definida ao carregar a rede do subdomínio).
// Usada para limitar a lista pública de instituições à rede do formulário.
let publicNetworkId: string | null = null;

export const setPublicNetworkId = (id: string | null) => {
  publicNetworkId = id;
};

export const getPublicNetworkId = () => publicNetworkId;
