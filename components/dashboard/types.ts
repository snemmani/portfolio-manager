export type ViewProps={data:any;portfolio:string;navigate:(view:string)=>void;setSelected:(holding:any)=>void;showExecution:(ticker:string,portfolio?:string,budget?:string,allowExit?:boolean,intent?:'profit')=>void;
 /** Switch to a page and portfolio together (one history entry). */
 openPortfolio?:(view:string,portfolio:string)=>void};
