// Thin per-user launcher. No renderer, credentials, or retired desktop code.
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Collections.Generic;
class AirStudioServer {
 [STAThread] static int Main(string[] args) {
  string folder=AppDomain.CurrentDomain.BaseDirectory, config=Path.Combine(folder,"launcher.json");
  try {
   var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(config,Encoding.UTF8));
   string python=(string)data["python"],source=(string)data["source"],serverConfig=(string)data["server_config"];
   string mutexName="Local\\AIRStudioServer-"+Convert.ToBase64String(Encoding.UTF8.GetBytes(serverConfig)).Replace("/","_").Replace("=","");
   bool created;using(var mutex=new Mutex(true,mutexName,out created)) {
    if(!created)return 0;
    int failures=0;
    while(failures<3) {
     var info=new ProcessStartInfo(python,"-X utf8 -u -m worker.unified_server --config \""+serverConfig+"\"");
     info.WorkingDirectory=source;info.UseShellExecute=false;info.CreateNoWindow=true;
     using(var child=Process.Start(info)) {
      DateTime started=DateTime.UtcNow;child.WaitForExit();if(child.ExitCode==0)return 0;
      if((DateTime.UtcNow-started).TotalMinutes>5)failures=0;
      failures++;File.AppendAllText(Path.Combine(folder,"launcher.log"),DateTime.UtcNow.ToString("o")+" child exit "+child.ExitCode+Environment.NewLine);
     }
     Thread.Sleep(Math.Min(30000,failures*5000));
    }
    return 1;
   }
  } catch(Exception e) {
   File.AppendAllText(Path.Combine(folder,"launcher.log"),DateTime.UtcNow.ToString("o")+" "+e.GetType().Name+": "+e.Message+Environment.NewLine);return 1;
  }
 }
}
