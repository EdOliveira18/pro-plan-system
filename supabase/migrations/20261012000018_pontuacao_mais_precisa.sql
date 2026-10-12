-- 6 casas ainda perdia o centavo na volta (custo_fabrica × pontuação) para custos de
-- dezenas de milhares: ex. custo 20.000,00 e venda 25.500,75 virava pontuação 1,275038
-- (arredondada), que ao multiplicar de volta dava 25.500,76. 10 casas resolve para
-- qualquer custo realista.
alter table ambientes alter column pontuacao type numeric(16,10);
